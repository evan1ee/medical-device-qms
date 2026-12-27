import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { encode } from 'uqr';
import { z } from 'zod';
import { approvalFunctions, ROSTER_KEY, temporaryPassword, workRoles } from '@qms/access';
import { auditHistory, isTestInstallation } from '@qms/kernel';
import { CurrentSession, Public, type Session } from './http.ts';
import { waitingFor } from './my-work.ts';
import { Services } from './services.ts';
import { softwareVersion } from './version.ts';

const id = z.uuid();
const reason = z.strictObject({ reason: z.string().min(1).max(2000) });
const approvalFunction = z.enum(approvalFunctions);
const credentials = z.strictObject({ username: z.string().max(100), password: z.string().max(200) }), code = z.string().max(20);
const signingIn = z.strictObject({ ...credentials.shape, code: code.optional() });
const appSetUp = z.strictObject({ ...credentials.shape, key: z.string().max(100) }), appConfirmation = z.strictObject({ token: z.string().max(100), code });
const accountCheck = z.strictObject({ hash: z.string().max(100), note: z.string().max(2000) });
const passwordChange = z.strictObject({ username: z.string().max(100), currentPassword: z.string().max(200), newPassword: z.string().max(200), code: code.optional() });
const confirmation = z.strictObject({ ...credentials.shape, subjectId: id, manifestHash: z.string().max(100), meaning: z.enum(['authored', 'reviewed', 'approved', 'performed', 'closed', 'participated']), approvalFunction: approvalFunction.nullable() });
const newUser = z.strictObject({ username: z.string().max(100), fullName: z.string().max(200), systemAdministrator: z.boolean().optional() });
const roster = z.strictObject({ entries: z.array(z.strictObject({ userId: id, approvalFunction, capacity: z.enum(['approver', 'delegate']) })).max(200), reason: z.string().max(2000).optional(), basedOn: z.string().max(100) });
const givenRole = z.strictObject({ role: z.enum(workRoles), ...reason.shape });
const delegation = z.strictObject({ approvalFunction, fromUserId: id, toUserId: id, startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), ...reason.shape });

/** Sign-ins and signatures stay out: this shows how an account was managed, not what its owner does. */
const accountSteps = ['user created', 'password reset by administrator', 'password reset on the server', 'password changed', 'app key given', 'app key given on the server', 'app key given at the first setup', 'app set up', 'user deactivated', 'user reactivated', ...workRoles.flatMap((r) => [`${r} role given`, `${r} role ended`])];

@ApiBearerAuth()
@Controller()
export class AccessController {
  constructor(@Inject(Services) private readonly s: Services) {}

  @Public() @Post('sign-in') @HttpCode(200)
  signIn(@Body({ schema: signingIn }) b: z.infer<typeof signingIn>) { return this.s.accounts.signIn(b.username, b.password, b.code); }
  @Public() @Post('change-password') @HttpCode(204)
  changePassword(@Body({ schema: passwordChange }) b: z.infer<typeof passwordChange>) { return this.s.accounts.changePassword(b.username, b.currentPassword, b.newPassword, b.code); }
  /** Before the first sign-in: the secret for an app, shown once. It counts only after a code was confirmed. */
  @Public() @Post('app-setup') @HttpCode(200)
  async beginApp(@Body({ schema: appSetUp }) b: z.infer<typeof appSetUp>) {
    const { token, secret, address } = await this.s.accounts.beginApp(b.username, b.password, b.key), { data, size } = encode(address, { ecc: 'M', border: 4 });
    return { token, secret, picture: { size, path: data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('') } };
  }
  @Public() @Post('app-setup/confirmation') @HttpCode(204)
  confirmApp(@Body({ schema: appConfirmation }) b: z.infer<typeof appConfirmation>) { return this.s.appCodes.confirm(b.token, b.code); }
  @Post('sign-out') @HttpCode(204)
  signOut(@CurrentSession() session: Session) { return this.s.accounts.signOut(session.actor, session.token); }
  @Get('me')
  async me(@CurrentSession() session: Session) {
    return this.s.uow.read(async (db) => ({ ...session.user, approvalFunctions: await this.s.approvers.functionsOf(db, session.user.id), workRoles: await this.s.workRoles.of(db, session.user.id), givesAppKeys: await this.s.appCodes.givesKeys(db, session.user.id), regulatoryLead: (await this.s.approvers.eligibility(db, session.user.id, 'regulatory')) !== null, testInstallation: await isTestInstallation(db), company: (await this.s.regulatory.company(db))?.name ?? null, systemAdministrator: session.user.systemAdministrator, malwareScanning: this.s.malwareScanning, version: softwareVersion }));
  }

  /** What the signed-in person can sign or decide now. */
  @Get('me/waiting')
  waiting(@CurrentSession() session: Session) { return this.s.uow.read((db) => waitingFor(this.s, db, session.user.id)); }

  /** Re-authentication for one signature. The answer is used in the signature request. */
  @Post('signature-confirmations')
  async confirm(@CurrentSession() session: Session, @Body({ schema: confirmation }) { username, password, ...intent }: z.infer<typeof confirmation>) {
    return { confirmation: await this.s.accounts.confirmIdentity(session.user, { username, password }, intent) };
  }

  @Get('users')
  users() { return this.s.accounts.list(); }
  @Post('users')
  async createUser(@CurrentSession() session: Session, @Body({ schema: newUser }) b: z.infer<typeof newUser>) { const password = temporaryPassword(); return { id: await this.s.accounts.createUser(session.actor, { ...b, temporaryPassword: password }), temporaryPassword: password }; }
  /** Only for an IT Admin, with what else matters when managing accounts. */
  @Get('accounts')
  async accounts(@CurrentSession() session: Session) {
    const accounts = await this.s.accounts.overview(session.actor);
    return this.s.uow.read(async (db) => { const roster = await this.s.approvers.inForce(db); return accounts.map((a) => ({ ...a, functions: roster.filter((e) => e.userId === a.id).map(({ approvalFunction, capacity }) => ({ approvalFunction, capacity })) })); });
  }
  @Get('accounts/:id/history')
  async accountHistory(@CurrentSession() session: Session, @Param('id', { schema: id }) userId: string) {
    await this.s.accounts.overview(session.actor); // Refuses everyone else.
    return (await this.s.uow.read((db) => auditHistory(db, 'user', userId))).filter((e) => accountSteps.includes(e.action));
  }
  /** Like a reset, it returns a temporary password that is shown only once. The IT Admin cannot choose one. */
  @Post('users/:id/reactivation') @HttpCode(200)
  async reactivate(@CurrentSession() session: Session, @Param('id', { schema: id }) userId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { const password = temporaryPassword(); await this.s.accounts.reactivate(session.actor, userId, password, b.reason); return { temporaryPassword: password }; }
  @Post('users/:id/password-reset') @HttpCode(200)
  async resetPassword(@CurrentSession() session: Session, @Param('id', { schema: id }) userId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { const password = temporaryPassword(); await this.s.accounts.resetPassword(session.actor, userId, password, b.reason); return { temporaryPassword: password }; }
  @Post('users/:id/deactivation') @HttpCode(204)
  deactivate(@CurrentSession() session: Session, @Param('id', { schema: id }) userId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.accounts.deactivate(session.actor, userId, b.reason); }

  /** Only for Quality, never for an IT Admin (ACC-4). The key is shown only once. */
  @Post('users/:id/app-key') @HttpCode(200)
  async giveAppKey(@CurrentSession() session: Session, @Param('id', { schema: id }) userId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return { key: await this.s.appCodes.giveKey(session.actor, userId, b.reason) }; }
  /** Only for a Quality approver (ACC-8). */
  @Post('users/:id/roles') @HttpCode(204)
  giveRole(@CurrentSession() session: Session, @Param('id', { schema: id }) userId: string, @Body({ schema: givenRole }) b: z.infer<typeof givenRole>) { return this.s.uow.run(session.actor, (tx) => this.s.workRoles.give(tx, userId, b.role, b.reason)); }
  @Post('users/:id/roles/end') @HttpCode(204)
  endRole(@CurrentSession() session: Session, @Param('id', { schema: id }) userId: string, @Body({ schema: givenRole }) b: z.infer<typeof givenRole>) { return this.s.uow.run(session.actor, (tx) => this.s.workRoles.end(tx, userId, b.role, b.reason)); }
  /** Who has an account and with which rights, for Quality's yearly check. */
  @Get('people')
  people(@CurrentSession() session: Session) { return this.s.appCodes.people(session.actor); }
  @Post('account-checks') @HttpCode(204)
  checkAccounts(@CurrentSession() session: Session, @Body({ schema: accountCheck }) b: z.infer<typeof accountCheck>) { return this.s.appCodes.confirmAccounts(session.actor, b.hash, b.note); }

  @Get('approver-roster')
  rosterHistory() { return this.s.uow.read(async (db) => this.s.items.history(db, (await this.s.items.byKey(db, ROSTER_KEY)).id)); }
  @Put('approver-roster/drafts/:revisionId') @HttpCode(204)
  editRoster(@CurrentSession() session: Session, @Param('revisionId', { schema: id }) revisionId: string, @Body({ schema: roster }) b: z.infer<typeof roster>) { return this.s.uow.run(session.actor, (tx) => this.s.approvers.editRoster(tx, revisionId, b.entries, b.reason, b.basedOn)); }

  @Get('delegations')
  delegations() { return this.s.uow.read((db) => this.s.approvers.delegationList(db)); }
  @Post('delegations')
  async delegate(@CurrentSession() session: Session, @Body({ schema: delegation }) b: z.infer<typeof delegation>) {
    return { id: await this.s.uow.run(session.actor, (tx) => this.s.approvers.delegate(tx, { ...b, startsAt: new Date(b.startsAt), endsAt: new Date(b.endsAt) })) };
  }
  @Post('delegations/:id/revocation') @HttpCode(204)
  revoke(@CurrentSession() session: Session, @Param('id', { schema: id }) delegationId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(session.actor, (tx) => this.s.approvers.revokeDelegation(tx, delegationId, b.reason)); }
}
