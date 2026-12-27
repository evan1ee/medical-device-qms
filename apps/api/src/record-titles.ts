import type { Fields } from '@qms/ai-work';
import { titleIn } from './ai/library.ts';
import { taskNames } from './audit-package/labels.ts';

const coded: Record<string, string> = { implemented: 'The control is implemented', effective: 'The control is effective', acceptable: 'Acceptable', not_acceptable: 'Not acceptable' };
/** For lists of all kinds of record. Some have no title of their own, only a choice that tells them apart. */
export const shownTitle = (content: object): string => {
  const c = content as Fields;
  return titleIn(c) || coded[c.aspect ?? c.result ?? ''] || taskNames[c.taskType ?? ''] || (c.market ?? '');
};
