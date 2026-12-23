export const purposes = ['verification', 'validation'] as const;
export const results = ['', 'pass', 'fail', 'not_tested'] as const;
export const dispositions = ['', 'results_valid', 'retest', 'design_change'] as const;
export type Purpose = (typeof purposes)[number];
export type Result = (typeof results)[number];
export type Disposition = (typeof dispositions)[number];
/** Why a test needs a deviation. */
export type Need = 'failed' | 'incomplete' | 'calibration';

export type Protocol = { productItemId: string; title: string; purpose: Purpose; method: string; sampleSize: number | null; sampleRationale: string };
/** One requirement as it was when the test started. Limits are exact decimals written as text. */
export type Check = { itemId: string; key: string; revisionId: string; hash: string; statement: string; criterion: string; lower: string | null; upper: string | null; unit: string };
export type Equipment = { name: string; calibrationDue: string | null; note: string };
export type Entry = { value: string | null; observation: string; result: Result };
export type SampleResult = { sample: string; entries: Entry[] };
export type TestEntries = { testedOn: string | null; samples: string; equipment: Equipment[]; results: SampleResult[]; notes: string; fileIds: string[] };
export type Test = TestEntries & {
  protocolItemId: string; protocolRevisionId: string; protocolLabel: string; checks: Check[];
  outputItemId: string; outputRevisionId: string; outputLabel: string; outputHash: string; retestOfId: string | null; testerId: string; changedFailures: string[];
};
export type DeviationEntries = { description: string; assessment: string; disposition: Disposition; fileIds: string[] };
export type Deviation = DeviationEntries & { testId: string; covers: Need[] };
