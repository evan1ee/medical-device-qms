import { sql } from 'drizzle-orm';
import { bigint, boolean, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { WorkRole } from '@qms/kernel';
import type { ApprovalFunction } from '../domain/approval-policy.ts';

export const access = pgSchema('access');
const at = (name: string) => timestamp(name, { withTimezone: true });

export const users = access.table('users', {
  id: uuid().primaryKey(),
  username: text().notNull().unique(),
  fullName: text('full_name').notNull(),
  systemAdministrator: boolean('system_administrator').notNull().default(false),
  active: boolean().notNull().default(true),
  passwordHash: text('password_hash').notNull(),
  mustChangePassword: boolean('must_change_password').notNull().default(true),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  pausedUntil: at('paused_until'),
  createdAt: at('created_at').notNull().defaultNow(),
});

/** The app on someone's phone that makes their sign-in codes. Without `confirmedAt` it is not in use yet. */
export const appCodes = access.table('app_codes', {
  userId: uuid('user_id').primaryKey().references(() => users.id),
  setUpKeyHash: text('set_up_key_hash'),
  setUpKeyExpiresAt: at('set_up_key_expires_at'),
  setUpTokenHash: text('set_up_token_hash'),
  /** Encrypted, because backups are kept by other people. */
  secret: text(),
  confirmedAt: at('confirmed_at'),
  /** The 30 seconds of the last code used, so that no code works twice. */
  lastStep: bigint('last_step', { mode: 'number' }),
});

/** Quality's yearly confirmation of who has an account, with what they saw. */
export const accountChecks = access.table('account_checks', {
  id: uuid().primaryKey(),
  checkedBy: uuid('checked_by').notNull().references(() => users.id),
  checkedAt: at('checked_at').notNull().defaultNow(),
  accounts: jsonb().notNull(),
  note: text().notNull(),
});

/** Who prepares records and who tests (ADR-036). A role that ended stays as history; giving it again adds a row. */
export const workRoles = access.table('work_roles', {
  id: uuid().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id),
  role: text().$type<WorkRole>().notNull(),
  /** Empty for the first setup and for the update that brought the roles. */
  givenBy: uuid('given_by').references(() => users.id),
  givenAt: at('given_at').notNull().defaultNow(),
  endedBy: uuid('ended_by').references(() => users.id),
  endedAt: at('ended_at'),
}, (t) => [uniqueIndex('work_roles_held').on(t.userId, t.role).where(sql`ended_at is null`)]);

export const sessions = access.table('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id),
  expiresAt: at('expires_at').notNull(),
  revokedAt: at('revoked_at'),
}, (t) => [index('sessions_user').on(t.userId)]);

export const identityConfirmations = access.table('identity_confirmations', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id),
  /** The package, record version or evidence set to be signed. */
  subjectId: uuid('subject_id').notNull(),
  manifestHash: text('manifest_hash').notNull(),
  meaning: text().notNull(),
  approvalFunction: text('approval_function'),
  expiresAt: at('expires_at').notNull(),
  usedAt: at('used_at'),
});

export const rosterEntries = access.table('roster_entries', {
  revisionId: uuid('revision_id').notNull(),
  userId: uuid('user_id').notNull().references(() => users.id),
  approvalFunction: text('approval_function').$type<ApprovalFunction>().notNull(),
  capacity: text().$type<'approver' | 'delegate'>().notNull(),
}, (t) => [primaryKey({ columns: [t.revisionId, t.userId, t.approvalFunction] })]);

export const delegations = access.table('delegations', {
  id: uuid().primaryKey(),
  approvalFunction: text('approval_function').$type<ApprovalFunction>().notNull(),
  fromUserId: uuid('from_user_id').notNull().references(() => users.id),
  toUserId: uuid('to_user_id').notNull().references(() => users.id),
  startsAt: at('starts_at').notNull(),
  endsAt: at('ends_at').notNull(),
  reason: text().notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  revokedAt: at('revoked_at'),
});
