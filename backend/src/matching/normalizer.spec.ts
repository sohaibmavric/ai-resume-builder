import {
  containsTerm,
  normalizeTerm,
  normalizeText,
  prepareCorpus,
} from './normalizer.js';

describe('normalizeText', () => {
  it('lowercases, strips noise punctuation and collapses whitespace', () => {
    expect(normalizeText('  Built   REST APIs (Python, Go)!  ')).toBe(
      'built rest apis python go',
    );
  });

  it('keeps meaningful symbols in tech terms', () => {
    expect(normalizeText('C++, C#, .NET and Node.js; CI/CD')).toBe(
      'c++ c# .net and node.js ci/cd',
    );
  });

  it('drops trailing punctuation dots', () => {
    expect(normalizeText('I love Python.')).toBe('i love python');
  });
});

describe('normalizeTerm', () => {
  it.each([
    ['JS', 'javascript'],
    ['Node.js', 'node'],
    ['K8s', 'kubernetes'],
    ['Postgres', 'postgresql'],
    ['RESTful APIs', 'rest'],
    ['CI/CD', 'continuous integration'],
    ['Test-Driven Development', 'test driven development'],
    ['Kubernetes', 'kubernetes'],
    ['C#', 'c#'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeTerm(input)).toBe(expected);
  });
});

describe('containsTerm', () => {
  const corpus = prepareCorpus(
    'Led migration of Node.js services to K8s on AWS; built RESTful APIs with PostgreSQL. Practised TDD and CI/CD.',
  );

  it.each([
    'Node',
    'Kubernetes',
    'Amazon Web Services',
    'REST',
    'Postgres',
    'test-driven development',
    'continuous integration',
  ])('finds %s through synonyms', (term) => {
    expect(containsTerm(corpus, term)).toBe(true);
  });

  it('matches whole words only', () => {
    expect(containsTerm(prepareCorpus('JavaScript developer'), 'Java')).toBe(
      false,
    );
    expect(containsTerm(prepareCorpus('Go and Golang'), 'go')).toBe(true);
    expect(containsTerm(prepareCorpus('good governance'), 'go')).toBe(false);
  });

  it('does not invent matches', () => {
    expect(containsTerm(corpus, 'Terraform')).toBe(false);
    expect(containsTerm(corpus, '')).toBe(false);
  });
});
