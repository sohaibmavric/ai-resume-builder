import { z } from 'zod';

/** Agent output schemas for tailoring (contracts/agents.md §3–§6). Strict-output friendly: required + nullable only. */

export const CAREER_STAGES = [
  'student',
  'entry',
  'mid',
  'senior',
  'executive',
  'career_change',
] as const;

export const sectionPlanSchema = z.object({
  careerStage: z.enum(CAREER_STAGES),
  sectionOrder: z.array(z.string().max(60)).max(20),
  summary: z.object({
    text: z.string().max(900),
    /** Profile ids the summary is built from (summary, experience, skill ids). */
    sourceIds: z.array(z.string()).max(40),
  }),
  experiences: z
    .array(
      z.object({
        entryId: z.string(),
        relevance: z.number().min(0).max(1),
        maxBullets: z.number().int().min(0).max(30),
        condense: z.boolean(),
      }),
    )
    .max(40),
  skillGroups: z
    .array(
      z.object({
        label: z.string().max(40),
        skillIds: z.array(z.string()).max(300),
      }),
    )
    .max(8),
  projects: z
    .array(
      z.object({ entryId: z.string(), relevance: z.number().min(0).max(1) }),
    )
    .max(20),
  educationIds: z.array(z.string()).max(15),
  certificationIds: z.array(z.string()).max(30),
  itemIds: z.array(z.string()).max(40),
});
export type SectionPlan = z.infer<typeof sectionPlanSchema>;

export const bulletRewriteSchema = z.object({
  bullets: z
    .array(
      z.object({
        text: z.string().max(400),
        sourceBulletIds: z.array(z.string()).min(1).max(4),
        keywordsUsed: z.array(z.string()).max(10),
      }),
    )
    .max(30),
});
export type BulletRewrite = z.infer<typeof bulletRewriteSchema>;

export const factCheckSchema = z.object({
  supported: z.boolean(),
  issues: z
    .array(
      z.object({
        bulletIndex: z.number().int(),
        claim: z.string().max(200),
        reason: z.string().max(300),
      }),
    )
    .max(20),
});
export type FactCheck = z.infer<typeof factCheckSchema>;

export const atsRecommendationsSchema = z.object({
  recommendations: z
    .array(
      z.object({
        severity: z.enum(['high', 'medium', 'low']),
        message: z.string().max(400),
        section: z.string().max(60).nullable(),
        /** rewrite = doable purely by rephrasing/reordering what the profile already says; needs_input = needs new facts. */
        kind: z.enum(['rewrite', 'needs_input']),
      }),
    )
    .max(12),
});
export type AtsRecommendations = z.infer<typeof atsRecommendationsSchema>;
