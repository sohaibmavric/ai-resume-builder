import type { AgentSpec } from '../ports/agent-runner.js';
import {
  ATS_OPTIMIZER_PROMPT,
  BULLET_WRITER_PROMPT,
  FACT_CHECK_PROMPT,
  SECTION_BUILDER_PROMPT,
} from '../prompts/tailoring.prompts.js';
import {
  atsRecommendationsSchema,
  bulletRewriteSchema,
  factCheckSchema,
  sectionPlanSchema,
} from '../schemas/tailoring.schemas.js';
import {
  fakeAtsReview,
  fakeBulletRewrite,
  fakeFactCheck,
  fakeSectionPlan,
} from './tailoring.fakes.js';

export const sectionBuilderAgent: AgentSpec<typeof sectionPlanSchema> = {
  name: 'section_builder',
  instructions: SECTION_BUILDER_PROMPT,
  outputType: sectionPlanSchema,
  model: 'default',
  temperature: 0.3,
  fake: fakeSectionPlan,
};

export const bulletWriterAgent: AgentSpec<typeof bulletRewriteSchema> = {
  name: 'bullet_writer',
  instructions: BULLET_WRITER_PROMPT,
  outputType: bulletRewriteSchema,
  model: 'default',
  temperature: 0.5,
  fake: fakeBulletRewrite,
};

/** Semantic guardrail (scope inflation etc.); deterministic rules run separately in FabricationGuardrail. */
export const factCheckAgent: AgentSpec<typeof factCheckSchema> = {
  name: 'fact_check',
  instructions: FACT_CHECK_PROMPT,
  outputType: factCheckSchema,
  model: 'fast',
  temperature: 0,
  fake: fakeFactCheck,
};

export const atsOptimizerAgent: AgentSpec<typeof atsRecommendationsSchema> = {
  name: 'ats_optimizer',
  instructions: ATS_OPTIMIZER_PROMPT,
  outputType: atsRecommendationsSchema,
  model: 'default',
  temperature: 0.2,
  fake: fakeAtsReview,
};
