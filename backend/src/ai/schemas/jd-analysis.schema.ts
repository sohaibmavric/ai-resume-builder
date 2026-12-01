import { z } from 'zod';

/** JdAnalysis (contracts/agents.md §2). Strict-output friendly: all properties required, no optional/defaults. */
export const KEYWORD_CATEGORIES = [
  'hard_skill',
  'tool',
  'soft_skill',
  'certification',
  'responsibility',
  'domain',
] as const;
export const KEYWORD_IMPORTANCE = [
  'required',
  'preferred',
  'mentioned',
] as const;
export const SENIORITIES = [
  'intern',
  'entry',
  'mid',
  'senior',
  'lead',
  'manager',
  'director',
  'executive',
] as const;

export const jdKeywordSchema = z.object({
  term: z.string().min(1).max(80),
  category: z.enum(KEYWORD_CATEGORIES),
  importance: z.enum(KEYWORD_IMPORTANCE),
  synonyms: z.array(z.string().max(80)).max(8),
});

export const jdAnalysisSchema = z.object({
  roleTitle: z.string().max(160),
  seniority: z.enum(SENIORITIES),
  keywords: z.array(jdKeywordSchema).max(80),
  responsibilities: z.array(z.string().max(300)).max(12),
  summary: z.string().max(400),
});

export type JdKeyword = z.infer<typeof jdKeywordSchema>;
export type JdAnalysis = z.infer<typeof jdAnalysisSchema>;
export type KeywordCategory = (typeof KEYWORD_CATEGORIES)[number];
export type KeywordImportance = (typeof KEYWORD_IMPORTANCE)[number];
