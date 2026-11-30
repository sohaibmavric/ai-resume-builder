import type { ProfileAggregate } from '../../profile/profile.view.js';
import type { SectionPlan } from '../schemas/tailoring.schemas.js';
import type { WrittenBullet } from './content-assembler.js';

export const ADDITIONAL_SKILLS_LABEL = 'Additional Skills';

/**
 * "Include everything" invariant: a tailored resume contains ALL profile data. The AI plan only orders, groups and
 * labels; whatever it left out is added back here, whatever it asked to condense is expanded, and bullet limits are
 * raised to the profile's own bullet count. Runs on a plan whose unknown ids were already removed.
 */
export function completePlan(
  plan: SectionPlan,
  a: ProfileAggregate,
): SectionPlan {
  const plannedExperiences = new Map(
    plan.experiences.map((e) => [e.entryId, e]),
  );
  const experiences = a.experiences.map((e) => ({
    entryId: e.id,
    relevance: plannedExperiences.get(e.id)?.relevance ?? 0,
    maxBullets: e.bullets.length,
    condense: false,
  }));
  // Keep the AI's relevance order for the experiences it ranked, then the rest.
  const rank = (id: string) => {
    const i = plan.experiences.findIndex((e) => e.entryId === id);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  experiences.sort((x, y) => rank(x.entryId) - rank(y.entryId));

  return {
    ...plan,
    experiences,
    skillGroups: completeSkillGroups(plan.skillGroups, a),
    projects: [
      ...plan.projects,
      ...missing(
        a.projects.map((p) => p.id),
        plan.projects.map((p) => p.entryId),
      ).map((entryId) => ({
        entryId,
        relevance: 0,
      })),
    ],
    educationIds: [
      ...plan.educationIds,
      ...missing(
        a.educations.map((e) => e.id),
        plan.educationIds,
      ),
    ],
    certificationIds: [
      ...plan.certificationIds,
      ...missing(
        a.certifications.map((c) => c.id),
        plan.certificationIds,
      ),
    ],
    itemIds: [
      ...plan.itemIds,
      ...missing(
        a.items.map((i) => i.id),
        plan.itemIds,
      ),
    ],
  };
}

function missing(all: string[], present: string[]): string[] {
  const have = new Set(present);
  return all.filter((id) => !have.has(id));
}

/** Every profile skill appears exactly once; skills the plan left out go to a trailing "Additional Skills" group. */
function completeSkillGroups(
  groups: SectionPlan['skillGroups'],
  a: ProfileAggregate,
): SectionPlan['skillGroups'] {
  const seen = new Set<string>();
  const deduped = groups
    .map((g) => ({
    ...g,
    skillIds: g.skillIds.filter((id) =>
      seen.has(id) ? false : (seen.add(id), true),
    ),
  }))
    .filter((g) => g.skillIds.length);
  const leftover = a.skills.map((s) => s.id).filter((id) => !seen.has(id));
  if (!leftover.length) return deduped;
  const label = deduped.length
    ? ADDITIONAL_SKILLS_LABEL
    : 'Skills';
  return [...deduped, { label, skillIds: leftover }];
}

const normalize = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Guarantees a role keeps at least as many bullets as the profile entry has, with no source bullet repeated:
 * source bullets no rewrite covers are inserted unchanged at their profile position (before the first bullet based on
 * a later source bullet), and if merged rewrites still leave the count short they are expanded to their originals,
 * skipping sources another bullet already covers. Never invents bullets: only the user's own text is added.
 */
export function completeBullets(
  checked: WrittenBullet[],
  source: Array<{ id: string; text: string }>,
): WrittenBullet[] {
  const index = new Map(source.map((s, i) => [s.id, i]));
  const original = (s: { id: string; text: string }): WrittenBullet => ({
    text: s.text,
    original: s.text,
    sourceBulletIds: [s.id],
    keywordsUsed: [],
    status: 'original',
  });
  const firstSource = (b: WrittenBullet) =>
    Math.min(...b.sourceBulletIds.map((id) => index.get(id) ?? Number.MAX_SAFE_INTEGER));
  const coveredBy = (list: WrittenBullet[], skip?: WrittenBullet) =>
    new Set(list.filter((b) => b !== skip).flatMap((b) => b.sourceBulletIds));

  const result = [...checked];
  const covered = coveredBy(result);
  source.forEach((s, k) => {
    if (covered.has(s.id)) return;
    const at = result.findIndex((b) => firstSource(b) > k);
    result.splice(at === -1 ? result.length : at, 0, original(s));
  });

  for (let i = 0; i < result.length && result.length < source.length; i += 1) {
    const b = result[i]!;
    if (b.sourceBulletIds.length < 2) continue;
    const others = coveredBy(result, b);
    const originals = b.sourceBulletIds
      .filter((id) => index.has(id) && !others.has(id))
      .map((id) => original(source[index.get(id)!]!));
    result.splice(i, 1, ...originals);
    i += originals.length - 1;
  }

  const seen = new Set<string>();
  return result.filter((b) => {
    const key = normalize(b.text);
    return seen.has(key) ? false : (seen.add(key), true);
  });
}
