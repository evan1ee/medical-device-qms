import { index, integer, jsonb, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import type { Acceptability, Aspect, Classification, ControlType, FmeaType, NewHazards, TriggerType } from '../domain/types.ts';
import type { MappingEntry } from '../domain/rating-mapping.ts';

export const risk = pgSchema('risk');

/** Levels are listed from lowest to highest. Tables are stored row by row. */
export const riskPlans = risk.table('risk_plans', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  scope: text().notNull(),
  reviewNeeds: text('review_needs').notNull(),
  severityLevels: text('severity_levels').array().notNull(),
  situationLevels: text('situation_levels').array().notNull(),
  harmLevels: text('harm_levels').array().notNull(),
  probabilityLevels: text('probability_levels').array().notNull(),
  /** Situation × harm gives a level of probability of harm. 0 means not decided. */
  combination: integer().array().notNull(),
  /** Severity × probability of harm. Empty means not decided. */
  acceptability: text().array().$type<Acceptability[]>().notNull(),
}, (t) => [index('risk_plans_product').on(t.productItemId)]);

export const hazards = risk.table('hazards', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  name: text().notNull(),
  description: text().notNull(),
  applicability: text().$type<'applies' | 'not_applicable'>().notNull(),
  rationale: text().notNull(),
}, (t) => [index('hazards_product').on(t.productItemId)]);

export const fmeas = risk.table('fmeas', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  name: text().notNull(),
  type: text().$type<FmeaType>().notNull(),
  scope: text().notNull(),
}, (t) => [index('fmeas_product').on(t.productItemId)]);

export const riskControls = risk.table('risk_controls', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  description: text().notNull(),
  type: text().$type<ControlType>().notNull(),
  newHazards: text('new_hazards').$type<NewHazards>().notNull(),
  newHazardsAssessment: text('new_hazards_assessment').notNull(),
}, (t) => [index('risk_controls_product').on(t.productItemId)]);

export const fmeaLines = risk.table('fmea_lines', {
  revisionId: uuid('revision_id').primaryKey(),
  fmeaItemId: uuid('fmea_item_id').notNull(),
  hazardItemId: uuid('hazard_item_id'),
  functionOrStep: text('function_or_step').notNull(),
  triggerType: text('trigger_type').$type<TriggerType>().notNull(),
  trigger: text().notNull(),
  cause: text().notNull(),
  hazardousSituation: text('hazardous_situation').notNull(),
  harm: text().notNull(),
  classification: text().$type<Classification>().notNull(),
  classificationRationale: text('classification_rationale').notNull(),
  initialSeverity: integer('initial_severity'),
  initialSituation: integer('initial_situation'),
  initialHarm: integer('initial_harm'),
  residualSeverity: integer('residual_severity'),
  residualSituation: integer('residual_situation'),
  residualHarm: integer('residual_harm'),
  furtherReduction: text('further_reduction').notNull(),
  benefitRisk: text('benefit_risk').notNull(),
}, (t) => [index('fmea_lines_fmea').on(t.fmeaItemId), index('fmea_lines_hazard').on(t.hazardItemId)]);

/** One conclusion about one control (RSK-4). The control and the evidence are links. */
export const controlConclusions = risk.table('control_conclusions', {
  revisionId: uuid('revision_id').primaryKey(),
  aspect: text().$type<Aspect>().notNull(),
  result: text().$type<'' | 'yes' | 'no'>().notNull(),
  rationale: text().notNull(),
  fileIds: uuid('file_ids').array().notNull(),
});

export const riskEvaluations = risk.table('risk_evaluations', {
  revisionId: uuid('revision_id').primaryKey(),
  productItemId: uuid('product_item_id').notNull(),
  result: text().$type<Acceptability>().notNull(),
  rationale: text().notNull(),
}, (t) => [index('risk_evaluations_product').on(t.productItemId)]);

/** Explains old FMEA ratings on the scales of one exact Risk Plan revision (RSK-9). It never sets a current rating. */
export const ratingMappings = risk.table('rating_mappings', {
  revisionId: uuid('revision_id').primaryKey(),
  fmeaItemId: uuid('fmea_item_id').notNull(),
  riskPlanRevisionId: uuid('risk_plan_revision_id').notNull(),
  rationale: text().notNull(),
  entries: jsonb().$type<MappingEntry[]>().notNull(),
}, (t) => [index('rating_mappings_fmea').on(t.fmeaItemId)]);
