import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JobError } from '../../jobs/job-handler.js';
import { MatchScoreService } from '../../matching/match-score.service.js';
import type { ProfileAggregate } from '../../profile/profile.view.js';
import { PlaywrightPdfRenderer } from '../../rendering/pdf/pdf-renderer.js';
import { TemplateRenderer } from '../../rendering/template-renderer.js';
import { fakeAnalyzeJd } from '../agents/jd-analyzer.fake.js';
import { FabricationGuardrail } from '../guardrails/fabrication.guardrail.js';
import { FakeAgentRunner } from '../ports/fake-agent-runner.js';
import type { BulletWriterInput, SectionBuilderInput } from './agent-inputs.js';
import { PageFitService } from './page-fit.service.js';
import {
  TailoringPipelineService,
  yearsOfExperience,
} from './tailoring-pipeline.service.js';

const jdText = readFileSync(
  join(
    import.meta.dirname,
    '..',
    '..',
    '..',
    'test',
    'fixtures',
    'jds',
    'backend-engineer.txt',
  ),
  'utf8',
);
const analysis = fakeAnalyzeJd(`Title: Senior Backend Engineer\n\n${jdText}`);

const bullet = (id: string, text: string, skillsUsed: string[] = []) => ({
  id,
  experienceId: 'x',
  text,
  metrics: null,
  skillsUsed,
  position: 0,
});

function aggregate(): ProfileAggregate {
  return {
    profile: {
      id: 'p1',
      userId: 'u1',
      fullName: 'Jordan Rivera',
      headline: 'Senior Backend Engineer',
      email: 'jordan@example.com',
      phone: '+1 415 555 0134',
      location: 'San Francisco, CA',
      links: [],
      sectionOrder: [],
      version: 7,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    summaries: [
      {
        id: 's1',
        profileId: 'p1',
        label: 'Default',
        text: 'Backend engineer building APIs in TypeScript and Go.',
        isDefault: true,
        position: 0,
      },
    ],
    experiences: [
      {
        id: 'e1',
        profileId: 'p1',
        company: 'Acme Cloud',
        title: 'Senior Backend Engineer',
        location: 'San Francisco, CA',
        employmentType: null,
        startDate: '2021-03-01',
        endDate: null,
        datePrecision: 'month',
        isCurrent: true,
        description: null,
        position: 0,
        bullets: [
          bullet(
            'b1',
            'Cut API p95 latency by 40% by introducing Redis caching for hot read paths',
            ['Redis'],
          ),
          bullet(
            'b2',
            'Led migration of 12 services from EC2 to Kubernetes, reducing monthly cost by $18K',
          ),
          bullet('b3', 'Mentored 4 engineers through design reviews'),
        ],
      },
      {
        id: 'e2',
        profileId: 'p1',
        company: 'Brightwave',
        title: 'Backend Engineer',
        location: 'Remote',
        employmentType: null,
        startDate: '2017-06-01',
        endDate: '2021-02-01',
        datePrecision: 'month',
        isCurrent: false,
        description: null,
        position: 1,
        bullets: [
          bullet(
            'b4',
            'Built an event-driven billing pipeline in Go processing 5M events per day',
          ),
          bullet(
            'b5',
            'Designed PostgreSQL schemas that cut query time from 30s to 2s',
          ),
        ],
      },
    ],
    educations: [
      {
        id: 'ed1',
        profileId: 'p1',
        institution: 'UC Berkeley',
        degree: 'BSc',
        fieldOfStudy: 'Computer Science',
        startDate: null,
        endDate: '2017-01-01',
        grade: null,
        honors: null,
        details: [],
        position: 0,
      },
    ],
    skills: [
      'TypeScript',
      'Go',
      'PostgreSQL',
      'Redis',
      'Docker',
      'Kubernetes',
      'Mentoring',
    ].map((name, i) => ({
      id: `k${i}`,
      profileId: 'p1',
      name,
      normalizedName: name.toLowerCase(),
      category: name === 'Mentoring' ? 'soft' : 'technical',
      proficiency: null,
      years: null,
      position: i,
      createdAt: new Date(),
    })) as ProfileAggregate['skills'],
    certifications: [],
    projects: [],
    items: [],
  } as ProfileAggregate;
}

describe('TailoringPipelineService', () => {
  const agents = new FakeAgentRunner();
  const pdf = new PlaywrightPdfRenderer();
  const pipeline = new TailoringPipelineService(
    agents,
    new FabricationGuardrail(),
    new MatchScoreService(),
    new PageFitService(new TemplateRenderer(), pdf),
  );
  const ctx = {
    setProgress: vi.fn(async () => undefined),
    signal: new AbortController().signal,
  };
  const run = (overrides: Partial<Parameters<typeof pipeline.run>[0]> = {}) =>
    pipeline.run(
      {
        aggregate: aggregate(),
        analysis,
        company: 'PayCo',
        targetPages: 1,
        ...overrides,
      },
      ctx,
    );

  afterEach(() => agents.reset());
  afterAll(() => pdf.onModuleDestroy());

  it('produces a tailored resume whose structured facts come from the profile, with before/after scores', async () => {
    const result = await run();
    const exp = result.content.sections.find((s) => s.kind === 'experience');
    expect(exp?.kind).toBe('experience');
    if (exp?.kind !== 'experience') return;
    expect(exp.items.map((i) => [i.company, i.title, i.startDate])).toEqual([
      ['Acme Cloud', 'Senior Backend Engineer', '2021-03-01'],
      ['Brightwave', 'Backend Engineer', '2017-06-01'],
    ]);
    expect(result.content.header.fullName).toBe('Jordan Rivera');
    expect(result.scoreAfter).toBeGreaterThanOrEqual(result.scoreBefore);
    expect(result.pageCount).toBe(1);
    expect(result.atsReport.checks.every((c) => c.passed)).toBe(true);
    expect(result.profileVersion).toBe(7);
    expect(ctx.setProgress).toHaveBeenCalledWith('writing_bullets');
  });

  it('never puts missing JD skills into the resume; reports them as gaps', async () => {
    const result = await run();
    const text = JSON.stringify(result.content);
    for (const gap of ['Kafka', 'Terraform', 'GraphQL'])
      expect(text).not.toContain(gap);
    expect(result.keywordReport.missing.map((m) => m.term)).toEqual(
      expect.arrayContaining(['Kafka', 'Terraform']),
    );
  });

  it('reverts AI bullets that invent numbers or skills, and records why', async () => {
    agents.respondWith('bullet_writer', (raw) => {
      const input = JSON.parse(raw) as BulletWriterInput;
      if (input.role.id !== 'e1')
        return {
          bullets: input.role.bullets
            .slice(0, 2)
            .map((b) => ({
              text: b.text,
              sourceBulletIds: [b.id],
              keywordsUsed: [],
            })),
        };
      return {
        bullets: [
          {
            text: 'Slashed API p95 latency by 75% with Redis caching',
            sourceBulletIds: ['b1'],
            keywordsUsed: [],
          },
          {
            text: 'Migrated 12 services to Kubernetes with Terraform and Kafka, saving $18K monthly',
            sourceBulletIds: ['b2'],
            keywordsUsed: ['Terraform'],
          },
          {
            text: 'Mentored 4 engineers through rigorous design reviews',
            sourceBulletIds: ['b3'],
            keywordsUsed: ['Mentoring'],
          },
        ],
      };
    });
    const result = await run();
    const exp = result.content.sections.find((s) => s.kind === 'experience');
    if (exp?.kind !== 'experience') throw new Error('no experience');
    const acme = exp.items[0]!.bullets;
    expect(acme[0]).toMatchObject({
      text: 'Cut API p95 latency by 40% by introducing Redis caching for hot read paths',
      status: 'original',
    });
    expect(acme[1]).toMatchObject({
      text: 'Led migration of 12 services from EC2 to Kubernetes, reducing monthly cost by $18K',
      status: 'original',
    });
    expect(acme[2]).toMatchObject({
      text: 'Mentored 4 engineers through rigorous design reviews',
      status: 'ai',
      sourceBulletIds: ['b3'],
    });
    const rules = result.guardrailReport.violations.map((v) => v.rule);
    expect(rules).toEqual(
      expect.arrayContaining(['NUMBER_NOT_IN_SOURCE', 'SKILL_NOT_IN_SOURCE']),
    );
    expect(JSON.stringify(result.content)).not.toMatch(/75%|Terraform|Kafka/);
  });

  it('removes bullets that reference another role and drops ids the profile does not have', async () => {
    agents.respondWith('section_builder', (raw) => {
      const input = JSON.parse(raw) as SectionBuilderInput;
      return {
        careerStage: 'senior',
        sectionOrder: ['summary', 'experience', 'skills', 'education'],
        summary: { text: '', sourceIds: [] },
        experiences: [
          { entryId: 'e1', relevance: 1, maxBullets: 3, condense: false },
          {
            entryId: 'ghost-role',
            relevance: 1,
            maxBullets: 3,
            condense: false,
          },
        ],
        skillGroups: [
          {
            label: 'Technical',
            skillIds: [...input.profile.skills.map((s) => s.id), 'ghost-skill'],
          },
        ],
        projects: [],
        educationIds: ['ed1', 'ghost-degree'],
        certificationIds: [],
        itemIds: [],
      };
    });
    agents.respondWith('bullet_writer', () => ({
      bullets: [
        {
          text: 'Built a billing pipeline in Go',
          sourceBulletIds: ['b4'],
          keywordsUsed: [],
        },
      ],
    }));
    const result = await run();
    const rules = result.guardrailReport.violations.map(
      (v) => `${v.rule}:${v.detail}`,
    );
    expect(rules).toEqual(
      expect.arrayContaining([
        'UNKNOWN_ENTRY_ID:ghost-role',
        'UNKNOWN_ENTRY_ID:ghost-skill',
        'UNKNOWN_ENTRY_ID:ghost-degree',
      ]),
    );
    expect(
      result.guardrailReport.violations.some(
        (v) => v.rule === 'FOREIGN_SOURCE_REF',
      ),
    ).toBe(true);
    // e2 was not planned: it is still included in full (never condensed or dropped).
    const exp = result.content.sections.find((s) => s.kind === 'experience');
    if (exp?.kind !== 'experience') throw new Error('no experience');
    expect(exp.items.map((i) => [i.entryId, i.condensed])).toEqual([
      ['e1', false],
      ['e2', false],
    ]);
    expect(exp.items.find((i) => i.entryId === 'e2')!.bullets).toHaveLength(2);
    // Empty summary from the agent → the user's default summary is used.
    expect(result.content.summary).toMatchObject({
      text: 'Backend engineer building APIs in TypeScript and Go.',
      status: 'original',
    });
  });

  it('replaces an AI summary that inflates experience or invents employers', async () => {
    agents.respondWith('section_builder', () => {
      return {
        careerStage: 'senior',
        sectionOrder: ['summary', 'experience', 'skills'],
        summary: {
          text: 'Senior engineer with 15 years at Google building Kafka platforms.',
          sourceIds: ['s1'],
        },
        experiences: [
          { entryId: 'e1', relevance: 1, maxBullets: 2, condense: false },
          { entryId: 'e2', relevance: 0.5, maxBullets: 1, condense: false },
        ],
        skillGroups: [],
        projects: [],
        educationIds: [],
        certificationIds: [],
        itemIds: [],
      };
    });
    const result = await run();
    expect(result.content.summary?.text).toBe(
      'Backend engineer building APIs in TypeScript and Go.',
    );
    expect(
      result.guardrailReport.violations
        .filter((v) => v.path === 'summary')
        .map((v) => v.action),
    ).toContain('kept_original');
  });

  it('falls back to original bullets when the writer fails, and fails safe when fact-check is unavailable', async () => {
    agents.respondWith('bullet_writer', () => new JobError('AI_FAILED'));
    const failedWriter = await run();
    expect(failedWriter.guardrailReport.violations).toEqual([]);

    agents.reset();
    agents.respondWith('bullet_writer', (raw) => {
      const input = JSON.parse(raw) as BulletWriterInput;
      return {
        bullets: input.role.bullets
          .slice(0, 1)
          .map((b) => ({
            text: `Successfully ${b.text.toLowerCase()}`,
            sourceBulletIds: [b.id],
            keywordsUsed: [],
          })),
      };
    });
    agents.respondWith('fact_check', () => new JobError('AI_FAILED'));
    const noFactCheck = await run();
    expect(
      noFactCheck.guardrailReport.violations.every(
        (v) => v.rule === 'FACT_CHECK' && v.action === 'reverted',
      ),
    ).toBe(true);
    expect(JSON.stringify(noFactCheck.content)).not.toContain('Successfully');
  });

  it('runs the semantic fact check on an AI summary and keeps the original when it fails (review #3)', async () => {
    agents.respondWith('section_builder', () => ({
      careerStage: 'senior',
      sectionOrder: ['summary', 'experience'],
      summary: { text: 'Engineering leader who drove company-wide platform strategy.', sourceIds: ['s1', 'not-a-real-id'] },
      experiences: [{ entryId: 'e1', relevance: 1, maxBullets: 2, condense: false }, { entryId: 'e2', relevance: 0.5, maxBullets: 1, condense: false }],
      skillGroups: [{ label: 'Kafka & Spark', skillIds: ['k0'] }],
      projects: [],
      educationIds: [],
      certificationIds: [],
      itemIds: [],
    }));
    agents.respondWith('fact_check', () => ({ supported: false, issues: [{ bulletIndex: 0, claim: 'company-wide strategy', reason: 'scope inflation' }] }));
    const result = await run();
    expect(result.content.summary?.text).toBe('Backend engineer building APIs in TypeScript and Go.');
    expect(result.guardrailReport.violations.some((v) => v.path === 'summary' && v.rule === 'FACT_CHECK')).toBe(true);
    // AI skill-group labels are checked too.
    const skills = result.content.sections.find((s) => s.kind === 'skills');
    if (skills?.kind !== 'skills') throw new Error('no skills');
    expect(skills.groups[0]!.label).toBe('Skills');
  });

  it('fails closed when the fact check says "not supported" without usable details (review #4)', async () => {
    agents.respondWith('bullet_writer', (raw) => {
      const input = JSON.parse(raw) as BulletWriterInput;
      return { bullets: input.role.bullets.slice(0, 1).map((b) => ({ text: `Spearheaded: ${b.text}`, sourceBulletIds: [b.id], keywordsUsed: [] })) };
    });
    agents.respondWith('fact_check', () => ({ supported: false, issues: [] }));
    const result = await run();
    expect(JSON.stringify(result.content)).not.toContain('Spearheaded');
  });

  describe('include-everything invariant (A018)', () => {
    /** Profile with extra old roles, a project, a certification, an award and a skill the plan will not choose. */
    function bigAggregate(): ProfileAggregate {
      const a = aggregate();
      const template = a.experiences[1]!;
      const old = ['e3', 'e4', 'e5', 'e6'].map((id, i) => ({
        ...template,
        id,
        company: `OldCo ${i}`,
        startDate: `${2010 + i}-01-01`,
        endDate: `${2011 + i}-01-01`,
        position: 2 + i,
        bullets: [
          bullet(`${id}b1`, `Maintained legacy service ${i} for internal users`),
          bullet(`${id}b2`, `Documented runbooks for team ${i}`),
          bullet(`${id}b3`, `Triaged support tickets for product ${i}`),
        ],
      }));
      a.experiences.push(...old);
      a.projects = [
        { id: 'pr1', profileId: 'p1', name: 'Garden Tracker', role: null, url: null, description: 'Tracks plants', bullets: [], skillsUsed: [], startDate: null, endDate: null, position: 0 },
      ] as ProfileAggregate['projects'];
      a.certifications = [
        { id: 'c1', profileId: 'p1', name: 'CKA', issuer: 'CNCF', issueDate: '2022-01-01', expiryDate: null, credentialId: null, position: 0 },
      ] as ProfileAggregate['certifications'];
      a.items = [
        { id: 'i1', profileId: 'p1', type: 'award', title: 'Hackathon Winner', subtitle: null, date: '2019-01-01', description: null, bullets: [], endDate: null, url: null, sectionTitle: null, position: 0 },
      ] as ProfileAggregate['items'];
      return a;
    }

    /** A selective, condensing plan that only picks the first skill: the worst case the pipeline must repair. */
    const selectivePlan = () => ({
      careerStage: 'senior' as const,
      sectionOrder: ['summary', 'experience', 'skills'],
      summary: { text: '', sourceIds: [] },
      experiences: [
        { entryId: 'e1', relevance: 1, maxBullets: 1, condense: false },
        { entryId: 'e3', relevance: 0.1, maxBullets: 0, condense: true },
      ],
      skillGroups: [{ label: 'Technical', skillIds: ['k0'] }],
      projects: [],
      educationIds: [],
      certificationIds: [],
      itemIds: [],
    });

    it('includes every experience, bullet, skill, education, certification, project and item even when the plan selects', async () => {
      agents.respondWith('section_builder', selectivePlan);
      agents.respondWith('bullet_writer', (raw) => {
        const input = JSON.parse(raw) as BulletWriterInput;
        // The writer also tries to drop bullets.
        return { bullets: input.role.bullets.slice(0, 1).map((b) => ({ text: b.text, sourceBulletIds: [b.id], keywordsUsed: [] })) };
      });
      const source = bigAggregate();
      const result = await run({ aggregate: source, targetPages: 2 });
      const { sections } = result.content;

      const exp = sections.find((s) => s.kind === 'experience');
      if (exp?.kind !== 'experience') throw new Error('no experience');
      expect(exp.items.map((i) => i.entryId).sort()).toEqual(source.experiences.map((e) => e.id).sort());
      for (const item of exp.items) {
        expect(item.condensed).toBe(false);
        const src = source.experiences.find((e) => e.id === item.entryId)!;
        expect(item.bullets.length).toBeGreaterThanOrEqual(src.bullets.length);
        // Every source bullet is represented; nothing invented.
        expect(new Set(item.bullets.flatMap((b) => b.sourceBulletIds))).toEqual(new Set(src.bullets.map((b) => b.id)));
      }

      const skills = sections.find((s) => s.kind === 'skills');
      if (skills?.kind !== 'skills') throw new Error('no skills');
      expect(skills.groups.flatMap((g) => g.skills.map((k) => k.id)).sort()).toEqual(source.skills.map((k) => k.id).sort());
      expect(skills.groups.at(-1)!.label).toBe('Additional Skills');

      const projects = sections.find((s) => s.kind === 'projects');
      expect(projects?.kind === 'projects' && projects.items.map((p) => p.entryId)).toEqual(['pr1']);
      const lines = (key: string) => {
        const section = sections.find((s) => s.key === key);
        return section?.kind === 'lines' ? section.items.map((i) => i.entryId) : [];
      };
      expect(lines('education')).toEqual(['ed1']);
      expect(lines('certifications')).toEqual(['c1']);
      expect(lines('awards')).toEqual(['i1']);
      expect(result.content.omitted).toEqual([]);
    });

    it('keeps bullet count when the writer merges bullets', async () => {
      agents.respondWith('bullet_writer', (raw) => {
        const input = JSON.parse(raw) as BulletWriterInput;
        return { bullets: [{ text: input.role.bullets.map((b) => b.text).join('; '), sourceBulletIds: input.role.bullets.map((b) => b.id), keywordsUsed: [] }] };
      });
      const result = await run();
      const exp = result.content.sections.find((s) => s.kind === 'experience');
      if (exp?.kind !== 'experience') throw new Error('no experience');
      expect(exp.items.map((i) => i.bullets.length)).toEqual([3, 2]);
    });

    it('treats the page target as soft: grows past targetPages and removes nothing', async () => {
      const a = bigAggregate();
      for (const e of a.experiences)
        for (let i = 0; i < 12; i += 1)
          e.bullets.push(bullet(`${e.id}x${i}`, `Delivered milestone ${i} for ${e.company} with a cross-functional squad across several quarters`));
      const result = await run({ aggregate: a, targetPages: 1 });
      expect(result.pageCount).toBeGreaterThan(1);
      expect(result.content.omitted).toEqual([]);
      const exp = result.content.sections.find((s) => s.kind === 'experience');
      if (exp?.kind !== 'experience') throw new Error('no experience');
      expect(exp.items.map((i) => i.bullets.length)).toEqual(
        exp.items.map((i) => a.experiences.find((e) => e.id === i.entryId)!.bullets.length),
      );
      expect(result.atsReport.checks.find((c) => c.id === 'page_length')?.passed).toBe(false);
    }, 60_000);
  });

  it('refuses an incomplete profile', async () => {
    const a = aggregate();
    a.profile.fullName = null;
    await expect(run({ aggregate: a })).rejects.toMatchObject({
      code: 'PROFILE_INCOMPLETE',
    });
  });
});

describe('yearsOfExperience', () => {
  it('merges overlapping roles', () => {
    const a = aggregate();
    expect(yearsOfExperience(a, new Date('2026-03-01'))).toBeCloseTo(8.7, 1);
  });
});
