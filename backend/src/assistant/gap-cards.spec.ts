import { describe, expect, it } from 'vitest';
import { kickoffMessage } from './assistant.prompt.js';
import type { JobGaps } from './assistant-tools.js';
import { newGapCards, suggestableGaps } from './gap-cards.js';
import { skillCategoryForKeyword } from './skill-intents.js';

const gaps: JobGaps = {
  jobDescriptionId: 'j',
  title: 'Backend Engineer',
  company: 'Globex',
  score: 31,
  missing: [
    { term: 'Kafka', importance: 'required', category: 'tool' },
    {
      term: 'relational databases',
      importance: 'required',
      category: 'hard_skill',
    },
    {
      term: 'AWS Certified Developer',
      importance: 'preferred',
      category: 'certification',
    },
    { term: 'mentoring', importance: 'preferred', category: 'soft_skill' },
    { term: 'fintech', importance: 'mentioned', category: 'domain' },
  ],
};

describe('keyword → skill category', () => {
  it('maps every category; certifications are not skills', () => {
    expect(skillCategoryForKeyword('hard_skill')).toBe('technical');
    expect(skillCategoryForKeyword('tool')).toBe('tool');
    expect(skillCategoryForKeyword('soft_skill')).toBe('soft');
    expect(skillCategoryForKeyword('domain')).toBe('domain');
    expect(skillCategoryForKeyword('responsibility')).toBe('technical');
    expect(skillCategoryForKeyword('certification')).toBeNull();
  });
});

describe('gap cards', () => {
  it('suggests skill-like keywords in order with their category and importance', () => {
    expect(
      suggestableGaps(gaps).map((c) => [c.name, c.category, c.importance]),
    ).toEqual([
      ['Kafka', 'tool', 'required'],
      ['relational databases', 'technical', 'required'],
      ['mentoring', 'soft', 'preferred'],
      ['fintech', 'domain', 'mentioned'],
    ]);
  });

  it('skips declined, in-profile and already-carded keywords (normalized)', () => {
    const skip = new Set(['kafka', 'mentoring']);
    expect(newGapCards(gaps, skip).map((c) => c.name)).toEqual([
      'relational databases',
      'fintech',
    ]);
  });

  it('creates nothing when every keyword is skipped', () => {
    expect(
      newGapCards(
        gaps,
        new Set(['kafka', 'relational databases', 'mentoring', 'fintech']),
      ),
    ).toEqual([]);
  });
});

describe('kickoffMessage', () => {
  it('counts the cards and asks the user to approve or reject', () => {
    const text = kickoffMessage(gaps);
    expect(text).toContain('31% of Backend Engineer at Globex');
    expect(text).toContain('4 missing keywords (2 required)');
    expect(text).toContain(
      'Approve the ones you genuinely have and reject the rest',
    );
    expect(text).toContain('draft achievement bullets');
  });

  it('keeps the no-gaps message', () => {
    expect(kickoffMessage({ ...gaps, missing: [] })).toMatch(
      /already covers every keyword/,
    );
  });
});
