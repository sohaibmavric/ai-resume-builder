import { z } from 'zod';
import {
  ITEM_TYPES,
  PROFICIENCIES,
  SKILL_CATEGORIES,
} from './entities/sections.entity.js';

/** Optional free text: trims, turns "" into null, and accepts null/undefined. */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const reqText = (max: number) => z.string().trim().min(1, 'Required').max(max);

/** Accepts YYYY, YYYY-MM or YYYY-MM-DD. */
export const dateInput = z
  .string()
  .trim()
  .regex(
    /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/,
    'Use YYYY, YYYY-MM or YYYY-MM-DD',
  );

const optDate = dateInput
  .nullish()
  .or(z.literal(''))
  .transform((v) => (v ? v : null));

const httpUrl = z
  .string()
  .trim()
  .max(500)
  .regex(/^https?:\/\/\S+$/i, 'Must be an http(s) URL');

const optUrl = httpUrl
  .nullish()
  .or(z.literal(''))
  .transform((v) => (v ? v : null));

const stringList = (maxItems: number, maxLen: number) =>
  z
    .array(z.string().trim().max(maxLen))
    .max(maxItems)
    .default([])
    .transform((list) => list.filter(Boolean));

export const profileHeaderSchema = z.strictObject({
  fullName: optText(120).optional(),
  headline: optText(200).optional(),
  email: z
    .email()
    .max(254)
    .nullish()
    .or(z.literal(''))
    .transform((v) => (v ? v : null))
    .optional(),
  phone: optText(40).optional(),
  location: optText(120).optional(),
  links: z
    .array(z.strictObject({ label: reqText(40), url: httpUrl }))
    .max(10)
    .optional(),
  sectionOrder: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
});
export type ProfileHeaderInput = z.infer<typeof profileHeaderSchema>;

export const summaryInputSchema = z.strictObject({
  label: reqText(80),
  text: reqText(1200),
  isDefault: z.boolean().default(false),
});

const metricSchema = z.strictObject({
  value: reqText(40),
  unit: optText(40),
  context: optText(120),
});

export const bulletInputSchema = z.strictObject({
  id: z.uuid().optional(),
  text: reqText(500),
  metrics: z
    .array(metricSchema)
    .max(10)
    .nullish()
    .transform((v) => (v && v.length ? v : null)),
  skillsUsed: stringList(20, 80),
});

export const experienceInputSchema = z
  .strictObject({
    company: reqText(160),
    title: reqText(160),
    location: optText(120),
    employmentType: optText(40),
    startDate: dateInput,
    endDate: optDate,
    isCurrent: z.boolean().default(false),
    description: optText(2000),
    bullets: z.array(bulletInputSchema).max(30).default([]),
  })
  .refine((v) => v.isCurrent || v.endDate, {
    path: ['endDate'],
    message: 'End date is required unless this is your current role',
  })
  .refine((v) => !v.endDate || toIsoDate(v.endDate).date >= toIsoDate(v.startDate).date, {
    path: ['endDate'],
    message: 'End date must be after the start date',
  })
  .refine((v) => !v.isCurrent || !v.endDate, {
    path: ['endDate'],
    message: 'A current role has no end date',
  });

export const educationInputSchema = z.strictObject({
  institution: reqText(200),
  degree: optText(160),
  fieldOfStudy: optText(160),
  startDate: optDate,
  endDate: optDate,
  grade: optText(40),
  honors: optText(500),
  details: stringList(10, 300),
});

export const skillInputSchema = z.strictObject({
  name: reqText(80),
  category: z.enum(SKILL_CATEGORIES),
  proficiency: z
    .enum(PROFICIENCIES)
    .nullish()
    .transform((v) => v ?? null),
  years: z
    .number()
    .min(0)
    .max(60)
    .nullish()
    .transform((v) => v ?? null),
});

export const certificationInputSchema = z.strictObject({
  name: reqText(200),
  issuer: optText(160),
  issueDate: optDate,
  expiryDate: optDate,
  credentialId: optText(120),
  url: optUrl,
});

export const projectInputSchema = z.strictObject({
  name: reqText(160),
  role: optText(120),
  url: optUrl,
  startDate: optDate,
  endDate: optDate,
  description: optText(2000),
  bullets: stringList(15, 500),
  skillsUsed: stringList(30, 80),
});

export const itemInputSchema = z
  .strictObject({
    type: z.enum(ITEM_TYPES),
    sectionTitle: optText(80),
    title: reqText(200),
    subtitle: optText(200),
    date: optDate,
    endDate: optDate,
    url: optUrl,
    description: optText(2000),
    bullets: stringList(15, 500),
  })
  .refine((v) => v.type !== 'custom' || v.sectionTitle, {
    path: ['sectionTitle'],
    message: 'Custom sections need a title',
  });

export const SECTION_SCHEMAS = {
  summaries: summaryInputSchema,
  experiences: experienceInputSchema,
  educations: educationInputSchema,
  skills: skillInputSchema,
  certifications: certificationInputSchema,
  projects: projectInputSchema,
  items: itemInputSchema,
} as const;

export type SectionName = keyof typeof SECTION_SCHEMAS;
export const SECTION_NAMES = Object.keys(SECTION_SCHEMAS) as SectionName[];
export const sectionNameSchema = z.enum(
  SECTION_NAMES as [SectionName, ...SectionName[]],
);

export type SectionInput<S extends SectionName> = z.output<
  (typeof SECTION_SCHEMAS)[S]
>;

export const reorderSchema = z.strictObject({
  ids: z.array(z.uuid()).max(200),
});

/** "2021" → 2021-01-01 (year); "2021-03" → 2021-03-01 (month); full dates pass through. */
export function toIsoDate(value: string): {
  date: string;
  precision: 'month' | 'year';
} {
  if (/^\d{4}$/.test(value))
    return { date: `${value}-01-01`, precision: 'year' };
  if (/^\d{4}-\d{2}$/.test(value))
    return { date: `${value}-01`, precision: 'month' };
  return { date: value, precision: 'month' };
}

export function toIsoDateOrNull(value: string | null): string | null {
  return value ? toIsoDate(value).date : null;
}
