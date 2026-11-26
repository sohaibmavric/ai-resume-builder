import { containsTerm, prepareCorpus } from '../../matching/normalizer.js';
import type {
  AtsReviewInput,
  BulletWriterInput,
  FactCheckInput,
  SectionBuilderInput,
} from '../tailoring/agent-inputs.js';
import type {
  AtsRecommendations,
  BulletRewrite,
  FactCheck,
  SectionPlan,
} from '../schemas/tailoring.schemas.js';

/**
 * Deterministic offline stand-ins (AI_FAKE=true). They select and order real profile content by JD relevance but never
 * invent or rewrite text, so offline behaviour is honest and tests stay reproducible.
 */

const GROUP_LABELS: Record<string, string> = {
  technical: 'Technical',
  tool: 'Tools & Platforms',
  domain: 'Domain',
  soft: 'Strengths',
  language: 'Languages',
};

function hits(text: string, keywords: string[]): string[] {
  const corpus = prepareCorpus(text);
  return keywords.filter((k) => containsTerm(corpus, k));
}

export function fakeSectionPlan(raw: string): SectionPlan {
  const input = JSON.parse(raw) as SectionBuilderInput;
  const { profile, job, targetPages } = input;
  const keywords = job.keywords.map((k) => k.term);
  const totalKeywords = Math.max(1, keywords.length);

  const experiences = profile.experiences.map((e, index) => {
    const text = [e.title, ...e.bullets.map((b) => b.text)].join('\n');
    const relevance = Math.min(
      1,
      hits(text, keywords).length / Math.min(totalKeywords, 8) +
        (index === 0 ? 0.2 : 0),
    );
    const old = index >= (targetPages === 1 ? 3 : 5);
    return {
      entryId: e.id,
      relevance: Math.round(relevance * 100) / 100,
      maxBullets: old ? 0 : index < 2 ? (targetPages === 1 ? 4 : 6) : 2,
      condense: old,
    };
  });

  const matchedSkills = new Set(
    profile.skills
      .filter(
        (s) =>
          hits(s.name, keywords).length > 0 ||
          keywords.some((k) => k.toLowerCase() === s.name.toLowerCase()),
      )
      .map((s) => s.id),
  );
  const groups = new Map<string, string[]>();
  for (const skill of [...profile.skills].sort(
    (a, b) => Number(matchedSkills.has(b.id)) - Number(matchedSkills.has(a.id)),
  )) {
    const label = GROUP_LABELS[skill.category] ?? 'Skills';
    groups.set(label, [...(groups.get(label) ?? []), skill.id]);
  }

  const preferred =
    profile.summaries.find((s) => s.id === input.preferredSummaryId) ??
    profile.summaries.find((s) => s.isDefault) ??
    profile.summaries[0];
  const summary = preferred
    ? { text: preferred.text, sourceIds: [preferred.id] }
    : profile.headline
      ? { text: profile.headline, sourceIds: ['profile'] }
      : { text: '', sourceIds: [] };

  const isStudent = profile.experiences.length === 0;
  return {
    careerStage: isStudent
      ? 'student'
      : profile.experiences.length > 3
        ? 'senior'
        : 'mid',
    sectionOrder: isStudent
      ? [
          'summary',
          'education',
          'projects',
          'skills',
          'experience',
          'certifications',
        ]
      : [
          'summary',
          'experience',
          'skills',
          'projects',
          'education',
          'certifications',
        ],
    summary,
    experiences,
    skillGroups: [...groups.entries()].map(([label, skillIds]) => ({
      label,
      skillIds,
    })),
    projects: profile.projects.map((p) => ({
      entryId: p.id,
      relevance: Math.min(
        1,
        hits(
          [p.name, p.description ?? '', ...p.bullets, ...p.skillsUsed].join(
            '\n',
          ),
          keywords,
        ).length / 4,
      ),
    })),
    educationIds: profile.educations.map((e) => e.id),
    certificationIds: profile.certifications.map((c) => c.id),
    itemIds: profile.items.map((i) => i.id),
  };
}

export function fakeBulletRewrite(raw: string): BulletRewrite {
  const input = JSON.parse(raw) as BulletWriterInput;
  const ranked = input.role.bullets
    .map((b, index) => ({ b, index, used: hits(b.text, input.jobKeywords) }))
    .sort((x, y) => y.used.length - x.used.length || x.index - y.index)
    .slice(0, input.maxBullets);
  return {
    bullets: ranked.map(({ b, used }) => ({
      text: b.text,
      sourceBulletIds: [b.id],
      keywordsUsed: used.slice(0, 10),
    })),
  };
}

export function fakeFactCheck(raw: string): FactCheck {
  const input = JSON.parse(raw) as FactCheckInput;
  const sourceNumbers = new Set(
    input.sources.bullets.join(' ').match(/\d+(?:[.,]\d+)?/g) ?? [],
  );
  const issues = input.rewritten.flatMap(({ index, text }) =>
    (text.match(/\d+(?:[.,]\d+)?/g) ?? [])
      .filter((n) => !sourceNumbers.has(n))
      .map((n) => ({
        bulletIndex: index,
        claim: n,
        reason: 'Number not present in the source bullets',
      })),
  );
  return { supported: issues.length === 0, issues };
}

export function fakeAtsReview(raw: string): AtsRecommendations {
  const input = JSON.parse(raw) as AtsReviewInput;
  const recommendations: AtsRecommendations['recommendations'] = [];
  if (input.keywordReport.missing.length) {
    recommendations.push({
      severity: 'high',
      message: `Missing job keywords: ${input.keywordReport.missing.slice(0, 6).join(', ')}. Add them to your profile only if you genuinely have these skills, then regenerate.`,
      section: 'skills',
    });
  }
  for (const check of input.formatChecks.filter((c) => !c.passed)) {
    recommendations.push({
      severity: 'medium',
      message: check.message,
      section: null,
    });
  }
  if (input.keywordReport.score >= 80) {
    recommendations.push({
      severity: 'low',
      message:
        'Strong keyword alignment. Review each bullet for clarity before sending.',
      section: null,
    });
  }
  return { recommendations };
}
