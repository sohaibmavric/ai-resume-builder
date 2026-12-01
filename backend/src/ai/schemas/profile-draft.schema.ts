import { z } from 'zod';
import {
  ITEM_TYPES,
  PROFICIENCIES,
  SKILL_CATEGORIES,
} from '../../profile/entities/sections.entity.js';

/**
 * ProfileDraft (contracts/agents.md §1). Shaped for OpenAI strict structured outputs:
 * every property is required, optional values are `nullable`, no records/defaults/formats.
 * The same schema validates the user-edited draft sent back on confirm.
 */
const confidence = z.number().min(0).max(1);

function field<T extends z.ZodType>(value: T) {
  return z.object({ value, confidence });
}

const text = (max: number) => z.string().max(max);
/** "YYYY" or "YYYY-MM" as written in the resume; validated again when merged. */
const yearMonth = z.string().max(10);

export const profileDraftSchema = z.object({
  contact: z.object({
    fullName: field(text(120)).nullable(),
    email: field(text(254)).nullable(),
    phone: field(text(40)).nullable(),
    location: field(text(120)).nullable(),
    links: z.array(z.object({ label: text(40), url: text(500) })).max(10),
  }),
  headline: field(text(200)).nullable(),
  summaries: z.array(text(1200)).max(5),
  experiences: z
    .array(
      z.object({
        company: field(text(160)),
        title: field(text(160)),
        location: text(120).nullable(),
        startDate: field(yearMonth),
        endDate: field(yearMonth).nullable(),
        isCurrent: z.boolean(),
        bullets: z.array(text(500)).max(30),
      }),
    )
    .max(40),
  educations: z
    .array(
      z.object({
        institution: field(text(200)),
        degree: text(160).nullable(),
        fieldOfStudy: text(160).nullable(),
        startDate: yearMonth.nullable(),
        endDate: yearMonth.nullable(),
        grade: text(40).nullable(),
        details: z.array(text(300)).max(10),
      }),
    )
    .max(15),
  skills: z
    .array(
      z.object({
        name: text(80),
        category: z.enum(SKILL_CATEGORIES),
        proficiency: z.enum(PROFICIENCIES).nullable(),
        confidence,
      }),
    )
    .max(150),
  certifications: z
    .array(
      z.object({
        name: text(200),
        issuer: text(160).nullable(),
        issueDate: yearMonth.nullable(),
      }),
    )
    .max(30),
  projects: z
    .array(
      z.object({
        name: text(160),
        description: text(2000).nullable(),
        url: text(500).nullable(),
        bullets: z.array(text(500)).max(15),
      }),
    )
    .max(30),
  otherItems: z
    .array(
      z.object({
        type: z.enum(ITEM_TYPES),
        sectionTitle: text(80),
        title: text(200),
        subtitle: text(200).nullable(),
        date: yearMonth.nullable(),
        description: text(2000).nullable(),
      }),
    )
    .max(40),
});

export type ProfileDraft = z.infer<typeof profileDraftSchema>;

export const LOW_CONFIDENCE = 0.7;
