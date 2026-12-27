import type { Account } from '../lib/types.ts';

export const accountState = (a: Account): string => (!a.active ? 'Deactivated' : a.locked ? 'Locked after too many wrong attempts' : a.pausedUntil ? 'Paused for up to 15 minutes after 5 wrong attempts' : a.mustChangePassword ? 'Active, temporary password not changed yet' : 'Active');
export const functionsOf = (a: Pick<Account, 'functions'>): string => a.functions.map((f) => `${f.approvalFunction[0]!.toUpperCase()}${f.approvalFunction.slice(1)}${f.capacity === 'delegate' ? ' (delegate)' : ''}`).join(', ') || '–';
