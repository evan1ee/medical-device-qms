export const MAX_DELEGATION_DAYS = 30;

/** DEL-1 and DEL-2. Returns readable problems. */
export function delegationProblems(d: { fromUserId: string; toUserId: string; startsAt: Date; endsAt: Date }, delegateIsQualified: boolean): string[] {
  const problems: string[] = [];
  if (d.fromUserId === d.toUserId) problems.push('a person cannot be their own delegate');
  if (!delegateIsQualified) problems.push('the delegate is not qualified for this function (DEL-1)');
  if (!(d.endsAt > d.startsAt)) problems.push('the end must be after the start (DEL-1)');
  if (d.endsAt.getTime() - d.startsAt.getTime() > MAX_DELEGATION_DAYS * 86_400_000) problems.push(`a delegation lasts at most ${MAX_DELEGATION_DAYS} days (DEL-2)`);
  return problems;
}
