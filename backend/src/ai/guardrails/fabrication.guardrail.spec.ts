import {
  FabricationGuardrail,
  type EntrySources,
} from './fabrication.guardrail.js';

const acme: EntrySources = {
  title: 'Senior Backend Engineer',
  company: 'Acme Cloud',
  dates: ['2021-03-01'],
  bullets: [
    'Cut API p95 latency by 40% by introducing Redis caching for hot read paths serving 2M requests per day',
    'Led migration of 12 services from EC2 to Kubernetes, reducing monthly infrastructure cost by $18K',
    'Contributed to on-call rotation and incident reviews',
  ],
  skillsUsed: ['Redis'],
};

const profileVocabulary = [
  'Acme Cloud',
  'Brightwave',
  'TypeScript',
  'Go',
  'PostgreSQL',
  'Kubernetes',
  'Redis',
  'AWS',
  'OpenTrace',
];

describe('FabricationGuardrail.checkBullet', () => {
  const guard = new FabricationGuardrail();
  const check = (text: string) =>
    guard.checkBullet(text, acme, profileVocabulary).map((v) => v.rule);

  it('accepts a faithful rewrite (stronger verb, reordered, same facts)', () => {
    expect(
      check(
        'Reduced API p95 latency 40% with Redis caching on hot read paths handling 2M daily requests',
      ),
    ).toEqual([]);
    expect(
      check(
        'Migrated 12 services from EC2 to Kubernetes, cutting monthly infrastructure spend by $18K',
      ),
    ).toEqual([]);
  });

  it.each([
    [
      'a new percentage',
      'Cut API p95 latency by 60% by introducing Redis caching',
    ],
    [
      'a rounded/approximated number',
      'Cut API latency by ~45% using Redis caching',
    ],
    [
      'a new team size',
      'Led a team of 8 engineers migrating services to Kubernetes',
    ],
    [
      'a new money amount',
      'Saved $250K by migrating 12 services to Kubernetes',
    ],
    ['a new user count', 'Served 10M users with Redis caching'],
  ])('rejects %s', (_label, text) => {
    expect(check(text)).toContain('NUMBER_NOT_IN_SOURCE');
  });

  it('rejects skills the role never mentioned, even if the JD wants them', () => {
    expect(
      check(
        'Cut API p95 latency by 40% by introducing Redis and Kafka caching',
      ),
    ).toContain('SKILL_NOT_IN_SOURCE');
    expect(
      check('Migrated 12 services to Kubernetes with Terraform'),
    ).toContain('SKILL_NOT_IN_SOURCE');
  });

  it('rejects a skill from another part of the profile attributed to this role', () => {
    // PostgreSQL is in the profile, but not in this role's sources.
    expect(
      check(
        'Cut API p95 latency by 40% by tuning PostgreSQL and Redis caching',
      ),
    ).toContain('SKILL_NOT_IN_SOURCE');
  });

  it('rejects unknown employers or products', () => {
    // A known platform name is caught by the skills rule; either way the bullet is rejected.
    expect(
      check(
        'Cut API p95 latency by 40% for Google Cloud customers using Redis',
      ),
    ).not.toEqual([]);
    expect(
      check('Cut API p95 latency by 40% for Netflix using Redis'),
    ).toContain('UNKNOWN_PROPER_NOUN');
    expect(
      check('Partnered with Stripe to cut API p95 latency by 40% using Redis'),
    ).toContain('UNKNOWN_PROPER_NOUN');
  });

  it('does not flag sentence-initial verbs, acronyms in the source, or known profile names', () => {
    expect(
      check(
        'Spearheaded Redis caching at Acme Cloud, cutting API p95 latency by 40%',
      ),
    ).toEqual([]);
  });
});

describe('FabricationGuardrail — review findings (number forms)', () => {
  const guard = new FabricationGuardrail();
  const withDates: EntrySources = {
    ...acme,
    dates: ['2019-03-15', '2021-02-01'],
  };
  const check = (text: string, sources = acme) =>
    guard.checkBullet(text, sources, profileVocabulary).map((v) => v.rule);

  it.each([
    [
      'magnitude words',
      'Grew revenue to 40 million by introducing Redis caching',
    ],
    ['number words', 'Led ten engineers migrating services to Kubernetes'],
    ['multiplier verbs', 'Doubled API throughput by introducing Redis caching'],
    ['n-fold', 'Achieved a two-fold latency improvement with Redis caching'],
    ['ordinals', 'Ranked 3rd in performance with Redis caching'],
    ['dozens', 'Migrated dozens of services to Kubernetes'],
  ])('rejects %s', (_label, text) => {
    expect(check(text)).toContain('NUMBER_NOT_IN_SOURCE');
  });

  it('does not let a non-percent source number vouch for a percentage', () => {
    const sources: EntrySources = {
      ...acme,
      bullets: [
        ...acme.bullets,
        'Cut reporting query time from 30s to 2s',
      ],
    };
    expect(
      check('Cut reporting query time from 30s to 2s (30%)', sources),
    ).toContain('NUMBER_NOT_IN_SOURCE');
    expect(
      check('Cut reporting query time from 30s to 2s', sources),
    ).not.toContain('NUMBER_NOT_IN_SOURCE');
  });

  it('does not let date parts whitelist numbers', () => {
    expect(
      check('Improved retention 15% with Redis caching', withDates),
    ).toContain('NUMBER_NOT_IN_SOURCE');
    expect(
      check(
        'Cut API p95 latency by 40% by introducing Redis caching since 2019',
        withDates,
      ),
    ).toEqual([]);
  });

  it('accepts magnitude words that the source also uses', () => {
    const src: EntrySources = {
      ...acme,
      bullets: ['Served 2 million requests per day with Redis caching'],
    };
    expect(
      check('Handled 2 million daily requests using Redis caching', src),
    ).toEqual([]);
    expect(check('Handled 2M daily requests using Redis caching', src)).toEqual(
      [],
    );
  });

  it('flags unknown non-ASCII names', () => {
    expect(
      check('Cut API p95 latency by 40% for Zalando using Redis caching'),
    ).toContain('UNKNOWN_PROPER_NOUN');
    expect(
      check(
        'Cut API p95 latency by 40% for Électricité customers using Redis caching',
      ),
    ).toContain('UNKNOWN_PROPER_NOUN');
  });
});

describe('FabricationGuardrail.checkSummary', () => {
  const guard = new FabricationGuardrail();
  const corpus = [
    'Backend engineer',
    ...acme.bullets,
    'TypeScript',
    'Go',
    'PostgreSQL',
    'Kubernetes',
    'Redis',
    'Acme Cloud',
    'Brightwave',
  ];

  it('accepts years of experience up to the computed total', () => {
    expect(
      guard.checkSummary(
        'Backend engineer with 8 years building TypeScript APIs on Kubernetes',
        corpus,
        profileVocabulary,
        8.7,
      ),
    ).toEqual([]);
  });

  it('rejects inflated years, unknown skills and unknown employers', () => {
    const rules = guard
      .checkSummary(
        'Backend engineer with 12 years at Netflix building Rust services',
        corpus,
        profileVocabulary,
        8.7,
      )
      .map((v) => v.rule);
    expect(rules).toEqual(
      expect.arrayContaining([
        'NUMBER_NOT_IN_SOURCE',
        'SKILL_NOT_IN_SOURCE',
        'UNKNOWN_PROPER_NOUN',
      ]),
    );
  });

  it('caps hyphenated and abbreviated year claims too', () => {
    const rules = (t: string) =>
      guard.checkSummary(t, corpus, profileVocabulary, 8.7).map((v) => v.rule);
    expect(
      rules('Backend engineer with a 12-year track record in TypeScript'),
    ).toContain('NUMBER_NOT_IN_SOURCE');
    expect(rules('Backend engineer, 12 yrs of TypeScript')).toContain(
      'NUMBER_NOT_IN_SOURCE',
    );
    expect(rules('Backend engineer with 8+ years of TypeScript')).toEqual([]);
  });
});

describe('FabricationGuardrail.checkLabel', () => {
  const guard = new FabricationGuardrail();
  const corpus = ['TypeScript', 'Kubernetes', 'Redis'];
  it('accepts generic labels and profile terms', () => {
    expect(
      guard.checkLabel('Cloud & DevOps', corpus, profileVocabulary),
    ).toEqual([]);
    expect(guard.checkLabel('Strengths', corpus, profileVocabulary)).toEqual(
      [],
    );
    expect(
      guard.checkLabel('Kubernetes Ecosystem', corpus, profileVocabulary)
        .length,
    ).toBe(1);
  });
  it('rejects labels that smuggle in claims', () => {
    expect(
      guard
        .checkLabel('Kafka & Spark', corpus, profileVocabulary)
        .map((v) => v.rule),
    ).toContain('SKILL_NOT_IN_SOURCE');
    expect(
      guard.checkLabel('Google Expertise', corpus, profileVocabulary).length,
    ).toBeGreaterThan(0);
    expect(
      guard
        .checkLabel('10 years of Leadership', corpus, profileVocabulary)
        .map((v) => v.rule),
    ).toContain('NUMBER_NOT_IN_SOURCE');
  });
});

describe('FabricationGuardrail — re-review findings', () => {
  const guard = new FabricationGuardrail();
  const check = (text: string, bullets = acme.bullets) =>
    guard
      .checkBullet(text, { ...acme, bullets }, profileVocabulary)
      .map((v) => v.rule);

  it.each([
    ['ms', 'Cut API p95 latency to 500ms with Redis caching'],
    ['GB', 'Cached 50GB of hot data in Redis'],
    ['TB', 'Migrated 10TB of data to Kubernetes'],
  ])('rejects numbers glued to units (%s)', (_u, text) => {
    expect(check(text)).toContain('NUMBER_NOT_IN_SOURCE');
  });

  it('accepts glued units that the source uses', () => {
    expect(
      check('Cut p95 latency to 120ms using Redis caching', [
        'Cut p95 latency to 120 ms with Redis caching',
      ]),
    ).toEqual([]);
  });

  it('compares spelled-out magnitudes by value', () => {
    expect(
      check('Served one million users with Redis caching', [
        'Served 2 million users with Redis caching',
      ]),
    ).toContain('NUMBER_NOT_IN_SOURCE');
    expect(
      check('Served two million users with Redis caching', [
        'Served 2 million users with Redis caching',
      ]),
    ).toEqual([]);
  });

  it('does not treat "score" as a quantity', () => {
    expect(
      check(
        'Improved the Redis cache hit score, cutting API p95 latency by 40%',
      ),
    ).toEqual([]);
  });
});
