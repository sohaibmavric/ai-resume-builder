import type { ProfileDraft } from '../ai/schemas/profile-draft.schema.js';
import type { ProfileAggregate } from '../profile/profile.view.js';
import { ProfileWriter } from '../profile/profile.writer.js';
import { ProfileMergeService } from './profile-merge.service.js';

const f = <T>(value: T) => ({ value, confidence: 0.9 });

function emptyDraft(): ProfileDraft {
  return {
    contact: {
      fullName: null,
      email: null,
      phone: null,
      location: null,
      links: [],
    },
    headline: null,
    summaries: [],
    experiences: [],
    educations: [],
    skills: [],
    certifications: [],
    projects: [],
    otherItems: [],
  };
}

function aggregate(
  overrides: Partial<ProfileAggregate> = {},
): ProfileAggregate {
  return {
    profile: {
      id: 'p1',
      userId: 'u1',
      fullName: 'Jordan Rivera',
      headline: null,
      email: 'old@example.com',
      phone: null,
      location: null,
      links: [{ label: 'GitHub', url: 'https://github.com/jrivera' }],
      sectionOrder: [],
      version: 3,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    summaries: [],
    experiences: [],
    educations: [],
    skills: [],
    certifications: [],
    projects: [],
    items: [],
    ...overrides,
  } as ProfileAggregate;
}

const acme = {
  id: 'exp-1',
  profileId: 'p1',
  company: 'Acme Cloud',
  title: 'Senior Backend Engineer',
  location: null,
  employmentType: null,
  startDate: '2021-03-01',
  endDate: null,
  datePrecision: 'month' as const,
  isCurrent: true,
  description: null,
  position: 0,
  bullets: [
    {
      id: 'b1',
      experienceId: 'exp-1',
      text: 'Cut API p95 latency by 40%',
      metrics: null,
      skillsUsed: [],
      position: 0,
    },
  ],
};

describe('ProfileMergeService.plan', () => {
  const service = new ProfileMergeService(new ProfileWriter());

  it('classifies contact fields as added, duplicate or conflict', () => {
    const draft = emptyDraft();
    draft.contact.fullName = f('jordan rivera');
    draft.contact.email = f('new@example.com');
    draft.contact.phone = f('+1 415 555 0134');
    draft.contact.links = [
      { label: 'GitHub', url: 'https://github.com/jrivera' },
      { label: 'LinkedIn', url: 'https://linkedin.com/in/jr' },
    ];
    const plan = service.plan(draft, aggregate());
    const byKey = Object.fromEntries(plan.map((i) => [i.key, i]));
    expect(byKey['contact.fullName']).toMatchObject({
      kind: 'duplicate',
      defaultAction: 'skip',
    });
    expect(byKey['contact.email']).toMatchObject({
      kind: 'conflict',
      defaultAction: 'skip',
      allowedActions: ['skip', 'replace'],
    });
    expect(byKey['contact.phone']).toMatchObject({
      kind: 'added',
      defaultAction: 'add',
    });
    expect(byKey['contact.links.0']!.kind).toBe('duplicate');
    expect(byKey['contact.links.1']!.kind).toBe('added');
  });

  it('matches an existing role by company + title + overlapping dates and proposes merging new bullets', () => {
    const draft = emptyDraft();
    draft.experiences.push({
      company: f('ACME cloud'),
      title: f('Senior Backend Engineer'),
      location: null,
      startDate: f('2021-03'),
      endDate: null,
      isCurrent: true,
      bullets: [
        'Cut API p95 latency by 40%',
        'Led migration of 12 services to Kubernetes',
      ],
    });
    const [item] = service.plan(draft, aggregate({ experiences: [acme] }));
    expect(item).toMatchObject({
      kind: 'duplicate',
      existingId: 'exp-1',
      defaultAction: 'merge_bullets',
    });
    expect(item!.summary).toContain('1 new bullet');
  });

  it('treats the same title at the same company in a different period as a new role', () => {
    const draft = emptyDraft();
    draft.experiences.push({
      company: f('Acme Cloud'),
      title: f('Senior Backend Engineer'),
      location: null,
      startDate: f('2015-01'),
      endDate: f('2016-01'),
      isCurrent: false,
      bullets: [],
    });
    expect(
      service.plan(draft, aggregate({ experiences: [acme] }))[0]!.kind,
    ).toBe('added');
  });

  it('flags unreadable dates as issues instead of guessing', () => {
    const draft = emptyDraft();
    draft.experiences.push({
      company: f('Initech'),
      title: f('Engineer'),
      location: null,
      startDate: f('sometime'),
      endDate: null,
      isCurrent: false,
      bullets: [],
    });
    const [item] = service.plan(draft, aggregate());
    expect(item!.issues).toEqual([
      'Start date is missing or unreadable (use YYYY-MM)',
      'End date is missing or unreadable (use YYYY-MM), or mark the role as current',
    ]);
  });

  it('dedupes skills against the profile (synonyms) and within the draft', () => {
    const draft = emptyDraft();
    draft.skills = [
      {
        name: 'Node.js',
        category: 'technical',
        proficiency: null,
        confidence: 0.9,
      },
      { name: 'Go', category: 'technical', proficiency: null, confidence: 0.9 },
      {
        name: 'golang',
        category: 'technical',
        proficiency: null,
        confidence: 0.9,
      },
    ];
    const plan = service.plan(
      draft,
      aggregate({
        skills: [
          {
            id: 's1',
            profileId: 'p1',
            name: 'nodejs',
            normalizedName: 'node',
            category: 'technical',
            proficiency: null,
            years: null,
            position: 0,
            createdAt: new Date(),
          },
        ],
      }),
    );
    expect(plan.map((i) => [i.summary, i.kind, i.existingId])).toEqual([
      ['Node.js', 'duplicate', 's1'],
      ['Go', 'added', null],
      ['golang', 'duplicate', null],
    ]);
    expect(plan[2]!.allowedActions).toEqual(['skip']);
  });
});
