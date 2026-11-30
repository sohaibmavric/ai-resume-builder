import type { WrittenBullet } from './content-assembler.js';
import { completeBullets, completePlan } from './plan-completion.js';
import type { ProfileAggregate } from '../../profile/profile.view.js';
import type { SectionPlan } from '../schemas/tailoring.schemas.js';

const source = [1, 2, 3].map((n) => ({ id: `s${n}`, text: `Source bullet ${n}` }));
const written = (text: string, ...ids: string[]): WrittenBullet => ({
  text,
  original: text,
  sourceBulletIds: ids,
  keywordsUsed: [],
  status: 'ai',
});

describe('completeBullets', () => {
  it('never repeats a source bullet when overlapping merges are expanded', () => {
    const result = completeBullets(
      [written('A merges 1+2', 's1', 's2'), written('B merges 2+3', 's2', 's3')],
      source,
    );
    expect(result.map((b) => b.text)).toEqual(source.map((s) => s.text));
    expect(new Set(result.map((b) => b.text)).size).toBe(result.length);
  });

  it('inserts uncovered originals at their profile position', () => {
    const result = completeBullets([written('Rewritten 3', 's3'), written('Rewritten 1', 's1')], source);
    // s2 sits before the first bullet based on a later source (s3 is at index 2, so s2 goes right before it).
    expect(result.map((b) => b.sourceBulletIds[0])).toEqual(['s2', 's3', 's1']);
  });

  it('dedupes by normalized text', () => {
    const result = completeBullets([written('Same  text', 's1'), written('same text', 's2'), written('Other', 's3')], source);
    expect(result.map((b) => b.text)).toEqual(['Same  text', 'Other']);
  });
});

describe('completePlan', () => {
  it('drops skill groups left empty after deduplication', () => {
    const a = { experiences: [], skills: [{ id: 'k1' }, { id: 'k2' }], projects: [], educations: [], certifications: [], items: [] } as unknown as ProfileAggregate;
    const plan = {
      careerStage: 'mid', sectionOrder: [], summary: { text: '', sourceIds: [] }, experiences: [], projects: [],
      skillGroups: [{ label: 'A', skillIds: ['k1', 'k2'] }, { label: 'B', skillIds: ['k1'] }],
      educationIds: [], certificationIds: [], itemIds: [],
    } as SectionPlan;
    expect(completePlan(plan, a).skillGroups).toEqual([{ label: 'A', skillIds: ['k1', 'k2'] }]);
  });
});
