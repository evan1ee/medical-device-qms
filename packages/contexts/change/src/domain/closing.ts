import { isDate } from './release.ts';

/** Work that follows a change, such as training or using up stock. The plan holds the ones that Gate 1 approved. */
export type FollowUpAction = { id: string; text: string; ownerId: string; dueOn: string };
export type Finished = { outcome: string; byName: string; at: Date };
export type ActionState = FollowUpAction & { planned: boolean; finished: Finished | null };

/** Readable reasons why this is no usable action. A draft of a plan may still have them. */
export function actionProblems(a: Pick<FollowUpAction, 'text' | 'ownerId' | 'dueOn'>): string[] {
  const problems: string[] = [], name = a.text.trim() ? `the follow-up action "${a.text.trim()}"` : 'a follow-up action';
  if (!a.text.trim()) problems.push(`${name} does not say what to do`);
  if (!a.ownerId) problems.push(`${name} has no owner`);
  if (!isDate(a.dueOn)) problems.push(`${name} has no valid due date`);
  return problems;
}
/** Why a change cannot be closed yet (CHG-13). */
export function closingProblems(released: boolean, actions: ActionState[]): string[] {
  return [...(released ? [] : ['the change is not released yet (CHG-13)']), ...actions.filter((a) => !a.finished).map((a) => `the follow-up action "${a.text}" is still open (CHG-13)`)];
}
