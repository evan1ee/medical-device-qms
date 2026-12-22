import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { approvalFunctions, ROSTER_KEY, rosterFunctions } from '@qms/access';
import { isTestInstallation } from '@qms/kernel';
import { CurrentSession, Public, type Session } from './http.ts';
import { Services } from './services.ts';

const id = z.uuid();
const reason = z.strictObject({ reason: z.string().min(1).max(2000) });
const approvalFunction = z.enum(approvalFunctions), rosterFunction = z.enum(rosterFunctions);
const credentials = z.strictObject({ username: z.string().max(100), password: z.string().max(200) });
const passwordChange = z.strictObject({ username: z.string().max(100), currentPassword: z.string().max(200), newPassword: z.string().max(200) });
const confirmation = z.strictObject({ ...credentials.shape, subjectId: id, manifestHash: z.string().max(100), meaning: z.enum(['authored', 'reviewed', 'approved', 'performed', 'closed', 'participated']), approvalFunction: approvalFunction.nullable() });
const newUser = z.strictObject({ username: z.string().max(100), fullName: z.string().max(200), temporaryPassword: z.string().max(200), systemAdministrator: z.boolean().optional() });
const reset = z.strictObject({ temporaryPassword: z.string().max(200), ...reason.shape });
const roster = z.strictObject({ entries: z.array(z.strictObject({ userId: id, approvalFunction: rosterFunction, capacity: z.enum(['approver', 'delegate']) })).max(200), reason: z.string().max(2000).optional() });
const delegation = z.strictObject({ approvalFunction: rosterFunction, fromUserId: id, toUserId: id, startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), ...reason.shape });

@ApiBearerAuth()
@Controller()
export class AccessController {
  constructor(@Inject(Services) private readonly s: Services) {}

  @Public() @Post('sign-in') @HttpCode(200)
  signIn(@Body({ schema: credentials }) b: z.infer<typeof credentials>) { return this.s.accounts.signIn(b.username, b.password); }
  @Public() @Post('change-password') @HttpCode(204)
  changePassword(@Body({ schema: passwordChange }) b: z.infer<typeof passwordChange>) { return this.s.accounts.changePassword(b.username, b.currentPassword, b.newPassword); }
  @Post('sign-out') @HttpCode(204)
  signOut(@CurrentSession() session: Session) { return this.s.accounts.signOut(session.actor, session.token); }
  @Get('me')
  async me(@CurrentSession() session: Session) {
    return this.s.uow.read(async (db) => ({ ...session.user, approvalFunctions: await this.s.approvers.functionsOf(db, session.user.id), regulatoryLead: (await this.s.approvers.eligibility(db, session.user.id, 'regulatory')) !== null, testInstallation: await isTestInstallation(db) }));
  }

  /** Re-authentication for one signature. The answer is used in the signature request. */
  @Post('signature-confirmations')
  async confirm(@CurrentSession() session: Session, @Body({ schema: confirmation }) { username, password, ...intent }: z.infer<typeof confirmation>) {
    return { confirmation: await this.s.accounts.confirmIdentity(session.user, { username, password }, intent) };
  }

  @Get('users')
  users() { return this.s.accounts.list(); }
  @Post('users')
  async createUser(@CurrentSession() session: Session, @Body({ schema: newUser }) b: z.infer<typeof newUser>) { return { id: await this.s.accounts.createUser(session.actor, b) }; }
  @Post('users/:id/password-reset') @HttpCode(204)
  resetPassword(@CurrentSession() session: Session, @Param('id', { schema: id }) userId: string, @Body({ schema: reset }) b: z.infer<typeof reset>) { return this.s.accounts.resetPassword(session.actor, userId, b.temporaryPassword, b.reason); }
  @Post('users/:id/deactivation') @HttpCode(204)
  deactivate(@CurrentSession() session: Session, @Param('id', { schema: id }) userId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.accounts.deactivate(session.actor, userId, b.reason); }

  @Get('approver-roster')
  rosterHistory() { return this.s.uow.read(async (db) => this.s.items.history(db, (await this.s.items.byKey(db, ROSTER_KEY)).id)); }
  @Put('approver-roster/drafts/:revisionId') @HttpCode(204)
  editRoster(@CurrentSession() session: Session, @Param('revisionId', { schema: id }) revisionId: string, @Body({ schema: roster }) b: z.infer<typeof roster>) { return this.s.uow.run(session.actor, (tx) => this.s.approvers.editRoster(tx, revisionId, b.entries, b.reason)); }

  @Post('delegations')
  async delegate(@CurrentSession() session: Session, @Body({ schema: delegation }) b: z.infer<typeof delegation>) {
    return { id: await this.s.uow.run(session.actor, (tx) => this.s.approvers.delegate(tx, { ...b, startsAt: new Date(b.startsAt), endsAt: new Date(b.endsAt) })) };
  }
  @Post('delegations/:id/revocation') @HttpCode(204)
  revoke(@CurrentSession() session: Session, @Param('id', { schema: id }) delegationId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(session.actor, (tx) => this.s.approvers.revokeDelegation(tx, delegationId, b.reason)); }
}
