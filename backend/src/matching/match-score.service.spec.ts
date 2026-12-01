import type { JdAnalysis } from '../ai/schemas/jd-analysis.schema.js';
import { MatchScoreService } from './match-score.service.js';

const analysis: JdAnalysis = {
  roleTitle: 'Senior Backend Engineer',
  seniority: 'senior',
  summary: '',
  responsibilities: [],
  keywords: [
    {
      term: 'TypeScript',
      category: 'hard_skill',
      importance: 'required',
      synonyms: [],
    },
    {
      term: 'Kubernetes',
      category: 'tool',
      importance: 'required',
      synonyms: ['K8s'],
    },
    {
      term: 'PostgreSQL',
      category: 'tool',
      importance: 'preferred',
      synonyms: [],
    },
    {
      term: 'Terraform',
      category: 'tool',
      importance: 'preferred',
      synonyms: [],
    },
    {
      term: 'Mentoring',
      category: 'soft_skill',
      importance: 'mentioned',
      synonyms: [],
    },
    {
      term: 'design scalable APIs',
      category: 'responsibility',
      importance: 'required',
      synonyms: [],
    },
    {
      term: 'typescript',
      category: 'hard_skill',
      importance: 'required',
      synonyms: [],
    },
  ],
};

describe('MatchScoreService', () => {
  const service = new MatchScoreService();

  it('scores weighted coverage and reports placement', () => {
    const report = service.score(analysis, {
      summary: 'Backend engineer focused on TypeScript services',
      skills: 'TypeScript, Postgres, Docker',
      experience:
        'Migrated 12 services to k8s. Designed scalable REST APIs. Mentored 4 engineers.',
    });
    expect(report.matched.map((m) => m.term)).toEqual([
      'TypeScript',
      'Kubernetes',
      'PostgreSQL',
      'design scalable APIs',
      'Mentoring',
    ]);
    expect(report.matched[0]!.placement).toEqual(['summary', 'skills']);
    expect(report.missing.map((m) => m.term)).toEqual(['Terraform']);
    // weights: TS 3, K8s 3, Postgres 2, Terraform 2, Mentoring 0.4, phrase 1.8 → matched 10.2 / 12.2
    expect(report.score).toBe(84);
  });

  it('is deterministic and ignores duplicate keywords', () => {
    const corpus = { skills: 'TypeScript' };
    expect(service.score(analysis, corpus)).toEqual(
      service.score(analysis, corpus),
    );
    expect(service.score(analysis, corpus).matched).toHaveLength(1);
  });

  it('does not match substrings or partial phrases', () => {
    const report = service.score(analysis, {
      experience:
        'Worked on design reviews. Javascript. Postgresql-like stores',
    });
    expect(report.matched.map((m) => m.term)).toEqual(['PostgreSQL']);
  });

  it('returns 0 for an empty analysis', () => {
    expect(
      service.score({ ...analysis, keywords: [] }, { skills: 'anything' })
        .score,
    ).toBe(0);
  });
});
