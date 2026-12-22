import { boolean, index, integer, pgSchema, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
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
  createdAt: at('created_at').notNull().defaultNow(),
});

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

/** Content of the approver roster, a Controlled Item of type access.approver_roster. */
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
