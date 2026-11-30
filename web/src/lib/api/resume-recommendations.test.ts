import {
  applyOutcome,
  assistantDraft,
  canUndo,
  oneLine,
  recommendationAction,
  recommendationKind,
  recommendationViews,
  summarizeRecommendations,
} from './resume-recommendations';
import type { Recommendation, ResumeRevision } from './resume-types';

const rec = (over: Partial<Recommendation> = {}): Recommendation => ({ id: 'r1', kind: 'rewrite', severity: 'medium', message: 'Lead with keywords', section: 'summary', ...over });
const revision = (recommendations: Recommendation[], applied?: string[]) =>
  ({ atsReport: { overall: 80, checks: [], recommendations, appliedRecommendationIds: applied } }) as Pick<ResumeRevision, 'atsReport'>;

describe('recommendationKind (old resumes)', () => {
  it('uses the stored kind', () => {
    expect(recommendationKind({ kind: 'needs_input', section: 'summary' })).toBe('needs_input');
    expect(recommendationKind({ kind: 'rewrite', section: null })).toBe('rewrite');
  });
  it('treats a missing kind as rewrite when a section is set, else needs_input', () => {
    expect(recommendationKind({ section: 'experience' })).toBe('rewrite');
    expect(recommendationKind({ section: null })).toBe('needs_input');
  });
});

describe('recommendationAction', () => {
  it('applies only summary/experience rewrites; anything else goes to the assistant', () => {
    expect(recommendationAction({ kind: 'rewrite', section: 'summary' })).toBe('apply');
    expect(recommendationAction({ kind: 'rewrite', section: 'experience' })).toBe('apply');
    expect(recommendationAction({ kind: 'rewrite', section: 'skills' })).toBe('assistant');
    expect(recommendationAction({ kind: 'needs_input', section: 'experience' })).toBe('assistant');
    expect(recommendationAction({ section: 'skills' })).toBe('assistant');
    expect(recommendationAction({ section: null })).toBe('assistant');
  });
});

describe('recommendationViews / summary', () => {
  const recs = [
    rec({ id: 'low', severity: 'low' }),
    rec({ id: 'high', severity: 'high', kind: 'needs_input', section: 'skills' }),
    rec({ id: 'done', severity: 'high' }),
    rec({ id: undefined, kind: undefined, severity: 'medium' }),
  ];

  it('marks applied ids, sorts open items first by severity, and needs an id to be applicable', () => {
    const views = recommendationViews(revision(recs, ['done']));
    expect(views.map((v) => v.key)).toEqual(['high', 'idx-3', 'low', 'done']);
    expect(views.find((v) => v.key === 'done')?.applied).toBe(true);
    expect(views.find((v) => v.key === 'idx-3')?.canApply).toBe(false);
    expect(views.find((v) => v.key === 'low')?.canApply).toBe(true);
  });

  it('counts', () => {
    expect(summarizeRecommendations(recommendationViews(revision(recs, ['done'])))).toEqual({
      total: 4,
      applied: 1,
      applicable: 1,
      needsInput: 2,
      high: 1,
    });
  });
});

describe('canUndo', () => {
  it('is available only for an applied rec while the applying revision is current', () => {
    expect(canUndo({ source: 'section_regenerate', revisionNumber: 3 }, { applied: true })).toBe(true);
    expect(canUndo({ source: 'user_edit', revisionNumber: 3 }, { applied: true })).toBe(false);
    expect(canUndo({ source: 'section_regenerate', revisionNumber: 3 }, { applied: false })).toBe(false);
    expect(canUndo({ source: 'section_regenerate', revisionNumber: 1 }, { applied: true })).toBe(false);
  });
});

describe('applyOutcome', () => {
  it('reports guardrail blocks, no-ops, failures and success', () => {
    expect(applyOutcome({ status: 'succeeded', errorCode: null, result: { applied: false, blockedByGuardrails: true } })).toMatchObject({
      state: 'blocked',
      message: expect.stringContaining('without inventing facts'),
    });
    expect(applyOutcome({ status: 'succeeded', errorCode: null, result: { applied: false, blockedByGuardrails: false } }).state).toBe('unchanged');
    expect(applyOutcome({ status: 'failed', errorCode: 'SECTION_LOCKED', result: null }).message).toMatch(/locked/);
    expect(applyOutcome({ status: 'succeeded', errorCode: null, result: { applied: true } }).state).toBe('applied');
  });
});

describe('text helpers', () => {
  it('shortens long messages at a word boundary', () => {
    const long = 'word '.repeat(60);
    const short = oneLine(long, 40);
    expect(short.length).toBeLessThanOrEqual(41);
    expect(short.endsWith('…')).toBe(true);
    expect(oneLine('short one')).toBe('short one');
  });
  it('pre-fills the assistant with the recommendation but no facts', () => {
    const draft = assistantDraft({ message: 'Add metrics', section: 'experience' });
    expect(draft).toContain('Add metrics');
    expect(draft).toContain('experience section');
    expect(draft.trimEnd().endsWith(':')).toBe(true);
  });
});
