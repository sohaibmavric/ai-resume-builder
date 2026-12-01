import { z } from 'zod';
import { SKILL_CATEGORIES } from '../profile/entities/sections.entity.js';
import { dateInput } from '../profile/profile.schemas.js';

/** Proposal payloads (contracts/assistant.md). */
export const addSkillPayload = z.strictObject({
  name: z.string().trim().min(1).max(80),
  category: z.enum(SKILL_CATEGORIES),
});
export const removeSkillPayload = z.strictObject({
  skillId: z.uuid(),
  name: z.string().max(80),
});
export const addBulletPayload = z.strictObject({
  experienceId: z.uuid(),
  roleLabel: z.string().max(340),
  text: z.string().trim().min(1).max(500),
});
export const addCertificationPayload = z.strictObject({
  name: z.string().trim().min(1).max(200),
  issuer: z.string().trim().max(160).nullable(),
  issueDate: dateInput.nullable(),
});

export const PROPOSAL_TYPES = [
  'add_skill',
  'remove_skill',
  'add_bullet',
  'add_certification',
] as const;
export type ProposalType = (typeof PROPOSAL_TYPES)[number];

export type ProposalPayload =
  | z.infer<typeof addSkillPayload>
  | z.infer<typeof removeSkillPayload>
  | z.infer<typeof addBulletPayload>
  | z.infer<typeof addCertificationPayload>;

export const MAX_USER_MESSAGE = 4000;

export const sendMessageSchema = z.strictObject({
  jobDescriptionId: z.uuid().nullish(),
  text: z
    .string()
    .trim()
    .min(1, 'Type a message')
    .max(
      MAX_USER_MESSAGE,
      `Keep messages under ${MAX_USER_MESSAGE} characters`,
    ),
});

export const approveSchema = z.strictObject({
  text: z.string().trim().min(1).max(500).optional(),
});

export const conversationQuerySchema = z.object({
  jobDescriptionId: z.uuid().optional(),
});
