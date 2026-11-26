import { z } from 'zod';

/**
 * ResumeContent (contracts/agents.md): what a resume revision stores and the renderer draws.
 * Structured facts (company, title, dates, degree…) are always copied from the profile by code; only summary and
 * bullet text can come from AI, and every such item carries its source references.
 */

export const SOURCE_TYPES = [
  'experience',
  'bullet',
  'education',
  'skill',
  'certification',
  'project',
  'item',
  'summary',
  'profile',
] as const;
export const sourceRefSchema = z.object({
  type: z.enum(SOURCE_TYPES),
  id: z.string(),
});
export type SourceRef = z.infer<typeof sourceRefSchema>;

export const ITEM_STATUSES = [
  'ai',
  'accepted',
  'rejected',
  'edited',
  'original',
] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const bulletSchema = z.object({
  id: z.string(),
  text: z.string().max(600),
  /** The profile text this bullet was written from (shown in review; restored on reject). */
  original: z.string().max(600),
  sourceBulletIds: z.array(z.string()),
  status: z.enum(ITEM_STATUSES),
  keywordsUsed: z.array(z.string()),
  locked: z.boolean(),
  /** A user edit that adds claims not backed by the profile (warned, not blocked). */
  unverified: z.boolean().optional(),
});
export type ResumeBullet = z.infer<typeof bulletSchema>;

const dateString = z.string().nullable();

export const experienceItemSchema = z.object({
  entryId: z.string(),
  company: z.string(),
  title: z.string(),
  location: z.string().nullable(),
  startDate: z.string(),
  endDate: dateString,
  isCurrent: z.boolean(),
  datePrecision: z.enum(['month', 'year']),
  condensed: z.boolean(),
  bullets: z.array(bulletSchema),
});

export const projectItemSchema = z.object({
  entryId: z.string(),
  name: z.string(),
  role: z.string().nullable(),
  url: z.string().nullable(),
  bullets: z.array(bulletSchema),
});

export const skillGroupSchema = z.object({
  label: z.string(),
  skills: z.array(z.object({ id: z.string(), name: z.string() })),
});

/** Education, certifications, awards…: lines are formatted by code from profile fields. */
export const lineItemSchema = z.object({
  entryId: z.string(),
  heading: z.string(),
  subheading: z.string().nullable(),
  date: z.string().nullable(),
  lines: z.array(z.string()),
});

const base = { title: z.string(), locked: z.boolean() };

export const sectionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('experience'),
    key: z.literal('experience'),
    ...base,
    items: z.array(experienceItemSchema),
  }),
  z.object({
    kind: z.literal('projects'),
    key: z.literal('projects'),
    ...base,
    items: z.array(projectItemSchema),
  }),
  z.object({
    kind: z.literal('skills'),
    key: z.literal('skills'),
    ...base,
    groups: z.array(skillGroupSchema),
  }),
  z.object({
    kind: z.literal('lines'),
    key: z.string(),
    ...base,
    items: z.array(lineItemSchema),
  }),
]);
export type ResumeSection = z.infer<typeof sectionSchema>;

export const resumeContentSchema = z.object({
  header: z.object({
    fullName: z.string(),
    headline: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    location: z.string().nullable(),
    links: z.array(z.object({ label: z.string(), url: z.string() })),
  }),
  summary: z
    .object({
      text: z.string().max(1500),
      original: z.string().max(1500),
      sourceRefs: z.array(sourceRefSchema),
      status: z.enum(ITEM_STATUSES),
      locked: z.boolean(),
      unverified: z.boolean().optional(),
    })
    .nullable(),
  sections: z.array(sectionSchema),
  omitted: z.array(
    z.object({
      path: z.string(),
      label: z.string(),
      reason: z.enum(['page_fit', 'low_relevance', 'guardrail']),
    }),
  ),
});
export type ResumeContent = z.infer<typeof resumeContentSchema>;

export const designSettingsSchema = z.strictObject({
  templateId: z.string().max(40),
  themeId: z.string().max(40),
  fontId: z.string().max(40),
  fontSizePt: z.number().min(9).max(12).multipleOf(0.5),
  marginsIn: z.number().min(0.5).max(1),
  lineHeight: z.number().min(1.1).max(1.5),
  sectionOrder: z.array(z.string().max(60)).max(20),
  pageSize: z.enum(['letter', 'a4']),
});
export type DesignSettings = z.infer<typeof designSettingsSchema>;
