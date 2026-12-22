export const fmeaTypes = ['design', 'process', 'use'] as const;
export const triggerTypes = ['failure', 'use_error', 'normal_use'] as const;
export const classifications = ['safety', 'quality_only'] as const;
export const controlTypes = ['design', 'protective', 'information'] as const;
export const aspects = ['implemented', 'effective'] as const;
export type Aspect = (typeof aspects)[number];
export type FmeaType = (typeof fmeaTypes)[number];
export type TriggerType = (typeof triggerTypes)[number];
export type Classification = (typeof classifications)[number];
export type ControlType = (typeof controlTypes)[number];
export type NewHazards = '' | 'none' | 'found';
export type Acceptability = '' | 'acceptable' | 'not_acceptable';

export type RiskPlan = {
  productItemId: string; scope: string; reviewNeeds: string;
  severityLevels: string[]; situationLevels: string[]; harmLevels: string[]; probabilityLevels: string[];
  combination: number[]; acceptability: Acceptability[];
};
export type Hazard = { productItemId: string; name: string; description: string; applicability: 'applies' | 'not_applicable'; rationale: string };
export type Fmea = { productItemId: string; name: string; type: FmeaType; scope: string };
export type RiskControl = { productItemId: string; description: string; type: ControlType; newHazards: NewHazards; newHazardsAssessment: string };
export type FmeaLine = {
  fmeaItemId: string; hazardItemId: string | null; functionOrStep: string; triggerType: TriggerType; trigger: string; cause: string; hazardousSituation: string; harm: string;
  classification: Classification; classificationRationale: string;
  initialSeverity: number | null; initialSituation: number | null; initialHarm: number | null;
  residualSeverity: number | null; residualSituation: number | null; residualHarm: number | null;
  furtherReduction: string; benefitRisk: string;
};

export type ControlConclusion = { aspect: Aspect; result: '' | 'yes' | 'no'; rationale: string; fileIds: string[] };
export type RiskEvaluation = { productItemId: string; result: Acceptability; rationale: string };

export const missing = (value: string, name: string) => (value.trim() ? [] : [`${name} is missing`]);
