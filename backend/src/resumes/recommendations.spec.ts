import { recommendationId, recommendationKind, resolveRecommendations } from './recommendations.js';

describe('recommendations', () => {
  it('derives a stable id', () => {
    const r = { severity: 'high' as const, message: 'Do x', section: 'summary' };
    expect(recommendationId(r)).toBe(recommendationId({ ...r }));
    expect(recommendationId(r)).not.toBe(recommendationId({ ...r, message: 'Do y' }));
  });

  it('only summary/experience can be rewrites', () => {
    expect(recommendationKind({ kind: 'rewrite', section: 'summary' })).toBe('rewrite');
    expect(recommendationKind({ kind: 'rewrite', section: 'skills' })).toBe('needs_input');
    expect(recommendationKind({ kind: 'rewrite', section: null })).toBe('needs_input');
    expect(recommendationKind({ kind: 'needs_input', section: 'experience' })).toBe('needs_input');
  });

  it('fills id and kind for recommendations stored before they existed', () => {
    const [a, b, c] = resolveRecommendations([
      { severity: 'low', message: 'old one', section: 'experience' },
      { severity: 'low', message: 'old two', section: null },
      { severity: 'low', message: 'old three', section: 'skills' },
    ]);
    expect(a).toMatchObject({ kind: 'rewrite' });
    expect(a!.id).toMatch(/^rec_/);
    expect(b!.kind).toBe('needs_input');
    expect(c!.kind).toBe('needs_input');
  });
});
