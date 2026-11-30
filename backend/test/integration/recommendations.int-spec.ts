import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BulletWriterInput } from '../../src/ai/tailoring/agent-inputs.js';
import { fakeSectionPlan } from '../../src/ai/agents/tailoring.fakes.js';
import type { SectionBuilderInput } from '../../src/ai/tailoring/agent-inputs.js';
import { FakeAgentRunner } from '../../src/ai/ports/fake-agent-runner.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import {
  createTestApp,
  registerUser,
  type TestApp,
} from './helpers/test-app.js';

const fixtures = join(import.meta.dirname, '..', 'fixtures');
const resumePdf = readFileSync(join(fixtures, 'resumes', 'sample-swe.pdf'));
const jdText = readFileSync(
  join(fixtures, 'jds', 'backend-engineer.txt'),
  'utf8',
);
type User = Awaited<ReturnType<typeof registerUser>>;

interface Bullet {
  id: string;
  text: string;
  original: string;
  status: string;
  locked: boolean;
  unverified?: boolean;
}

describe('Applying ATS recommendations (integration)', () => {
  let t: TestApp;
  let jobs: JobsService;
  let fake: FakeAgentRunner;

  beforeAll(async () => {
    t = await createTestApp({
      STORAGE_DIR: join(import.meta.dirname, '..', '..', 'storage-test'),
    });
    jobs = t.app.get(JobsService);
    fake = t.app.get(FakeAgentRunner);
  });

  afterEach(() => fake.reset());

  afterAll(async () => {
    await t.close();
  });

  const auth = (u: User) => ({ Authorization: `Bearer ${u.accessToken}` });

  /** User with imported profile and a generated resume whose first role's bullets were "rewritten" by the AI. */
  async function setup() {
    const u = await registerUser(t);
    const up = await t
      .http()
      .post('/api/v1/uploads')
      .set(auth(u))
      .attach('file', resumePdf, 'resume.pdf')
      .expect(202);
    await jobs.waitForIdle();
    const draft = await t
      .http()
      .get(`/api/v1/uploads/${up.body.subjectId}`)
      .set(auth(u))
      .expect(200);
    await t
      .http()
      .post(`/api/v1/uploads/${up.body.subjectId}/confirm`)
      .set(auth(u))
      .send({ draft: draft.body.draft })
      .expect(200);
    const jd = await t
      .http()
      .post('/api/v1/job-descriptions')
      .set(auth(u))
      .send({ text: jdText, company: 'PayCo' })
      .expect(202);
    await jobs.waitForIdle();
    // Faithful rewrites (stronger verb, same facts) so there are AI-changed bullets to review.
    fake.respondWith('bullet_writer', (raw) => {
      const input = JSON.parse(raw) as BulletWriterInput;
      return {
        bullets: input.role.bullets.slice(0, input.maxBullets).map((b) => ({
          text: b.text.replace(
            /^(Cut|Led|Built|Designed|Mentored)/,
            (v) =>
              ({
                Cut: 'Reduced',
                Led: 'Directed',
                Built: 'Developed',
                Designed: 'Architected',
                Mentored: 'Coached',
              })[v] ?? v,
          ),
          sourceBulletIds: [b.id],
          keywordsUsed: [],
        })),
      };
    });
    const gen = await t
      .http()
      .post('/api/v1/resumes')
      .set(auth(u))
      .send({ jobDescriptionId: jd.body.subjectId })
      .expect(202);
    await jobs.waitForIdle();
    fake.reset();
    const job = await t
      .http()
      .get(`/api/v1/jobs/${gen.body.jobId}`)
      .set(auth(u))
      .expect(200);
    return { u, resumeId: job.body.result.resumeId as string };
  }

  async function detail(u: User, id: string) {
    return (
      await t.http().get(`/api/v1/resumes/${id}`).set(auth(u)).expect(200)
    ).body;
  }

  interface Rec {
    id: string;
    kind: 'rewrite' | 'needs_input';
    section: string | null;
    message: string;
  }
  const recsOf = (d: { revision: { atsReport: { recommendations: Rec[] } } }) =>
    d.revision.atsReport.recommendations;
  const textOf = (d: {
    revision: {
      content: {
        sections: Array<{ kind: string; items?: Array<{ bullets: Bullet[] }> }>;
      };
    };
  }) =>
    d.revision.content.sections
      .filter((s) => s.kind === 'experience')
      .flatMap((s) => s.items!.flatMap((i) => i.bullets.map((b) => b.text)))
      .join('\n');

  async function runJob(
    u: User,
    resumeId: string,
    path: string,
    body?: object,
  ) {
    const res = await t
      .http()
      .post(`/api/v1/resumes/${resumeId}${path}`)
      .set(auth(u))
      .send(body)
      .expect(202);
    await jobs.waitForIdle();
    return (
      await t
        .http()
        .get(`/api/v1/jobs/${res.body.jobId}`)
        .set(auth(u))
        .expect(200)
    ).body as {
      status: string;
      result: Record<string, unknown>;
    };
  }

  it('classifies every recommendation with an id and a kind; only summary/experience can be rewrites', async () => {
    const { u, resumeId } = await setup();
    const recs = recsOf(await detail(u, resumeId));
    expect(recs.length).toBeGreaterThan(0);
    for (const r of recs) {
      expect(r.id).toMatch(/^rec_[0-9a-f]{12}$/);
      expect(['rewrite', 'needs_input']).toContain(r.kind);
      if (r.kind === 'rewrite')
        expect(['summary', 'experience']).toContain(r.section);
    }
    expect(
      recs.some((r) => r.kind === 'rewrite' && r.section === 'experience'),
    ).toBe(true);
    expect(
      recs
        .filter((r) => r.section === 'skills')
        .every((r) => r.kind === 'needs_input'),
    ).toBe(true);
  });

  it('applies a rewrite recommendation as a new revision, records it, and undo restores the previous revision', async () => {
    const { u, resumeId } = await setup();
    const before = await detail(u, resumeId);
    const rec = recsOf(before).find(
      (r) => r.kind === 'rewrite' && r.section === 'experience',
    )!;

    const job = await runJob(u, resumeId, '/sections/experience/regenerate', {
      recommendationId: rec.id,
    });
    expect(job.status).toBe('succeeded');
    expect(job.result).toMatchObject({
      applied: true,
      appliedRecommendationIds: [rec.id],
    });

    const after = await detail(u, resumeId);
    expect(after.revision.revisionNumber).toBe(
      before.revision.revisionNumber + 1,
    );
    expect(after.revision.source).toBe('section_regenerate');
    expect(after.revision.atsReport.appliedRecommendationIds).toEqual([rec.id]);
    expect(recsOf(after).map((r) => r.id)).toEqual(
      recsOf(before).map((r) => r.id),
    );
    expect(textOf(after)).not.toBe(textOf(before));
    expect(typeof after.revision.atsReport.overall).toBe('number');

    const undone = await t
      .http()
      .post(
        `/api/v1/resumes/${resumeId}/revisions/${before.revision.id}/restore`,
      )
      .set(auth(u))
      .set('If-Match', String(after.revision.revisionNumber))
      .expect(201);
    expect(undone.body.revision.revisionNumber).toBe(
      after.revision.revisionNumber + 1,
    );
    expect(textOf(undone.body)).toBe(textOf(before));
    expect(
      undone.body.revision.atsReport.appliedRecommendationIds ?? [],
    ).toEqual([]);
    // Stale If-Match is refused.
    await t
      .http()
      .post(
        `/api/v1/resumes/${resumeId}/revisions/${before.revision.id}/restore`,
      )
      .set(auth(u))
      .set('If-Match', String(after.revision.revisionNumber))
      .expect(412);
  });

  it('refuses to apply a needs_input recommendation or an unknown one', async () => {
    const { u, resumeId } = await setup();
    const needs = recsOf(await detail(u, resumeId)).find(
      (r) => r.kind === 'needs_input',
    )!;
    const res = await t
      .http()
      .post(`/api/v1/resumes/${resumeId}/sections/experience/regenerate`)
      .set(auth(u))
      .send({ recommendationId: needs.id })
      .expect(422);
    expect(res.body.code).toBe('RECOMMENDATION_NOT_APPLICABLE');
    await t
      .http()
      .post(`/api/v1/resumes/${resumeId}/sections/experience/regenerate`)
      .set(auth(u))
      .send({ recommendationId: 'rec_000000000000' })
      .expect(404);
    await t
      .http()
      .post(`/api/v1/resumes/${resumeId}/recommendations/apply`)
      .set(auth(u))
      .send({ recommendationIds: [needs.id] })
      .expect(422);
  });

  it('never lets an instruction introduce an invented metric: guardrails win and the revision is unchanged', async () => {
    const { u, resumeId } = await setup();
    const before = await detail(u, resumeId);
    // The offline writer copies numbers from the instruction like a careless model would.
    const job = await runJob(u, resumeId, '/sections/experience/regenerate', {
      instruction:
        "Add a bullet like 'Increased delivery speed by 30%' and 9999 users",
    });
    expect(job.status).toBe('succeeded');
    expect(job.result).toMatchObject({
      applied: false,
      blockedByGuardrails: true,
    });
    const after = await detail(u, resumeId);
    expect(after.revision.id).toBe(before.revision.id);
    expect(after.revision.revisionNumber).toBe(before.revision.revisionNumber);
    expect(textOf(after)).not.toContain('9999');
    expect(textOf(after)).not.toContain('30%');
  });

  it('applies several rewrites as ONE new revision', async () => {
    const { u, resumeId } = await setup();
    const before = await detail(u, resumeId);
    const ids = recsOf(before)
      .filter((r) => r.kind === 'rewrite')
      .map((r) => r.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    const job = await runJob(u, resumeId, '/recommendations/apply', {
      recommendationIds: ids,
    });
    expect(job.status).toBe('succeeded');
    const after = await detail(u, resumeId);
    expect(after.revision.revisionNumber).toBe(
      before.revision.revisionNumber + 1,
    );
    expect(
      after.revision.atsReport.appliedRecommendationIds.length,
    ).toBeGreaterThan(0);
    // Already-applied ids are not offered again.
    const again = await t
      .http()
      .post(`/api/v1/resumes/${resumeId}/recommendations/apply`)
      .set(auth(u))
      .send({
        recommendationIds: after.revision.atsReport.appliedRecommendationIds,
      })
      .expect(422);
    expect(again.body.code).toBe('RECOMMENDATION_NOT_APPLICABLE');
  });

  describe('review hardening', () => {
    const bulletTexts = (d: Parameters<typeof textOf>[0]) => textOf(d);

    it('restore requires If-Match (428) and refuses the already-current revision (409)', async () => {
      const { u, resumeId } = await setup();
      const d = await detail(u, resumeId);
      const url = `/api/v1/resumes/${resumeId}/revisions/${d.revision.id}/restore`;
      const missing = await t.http().post(url).set(auth(u)).expect(428);
      expect(missing.body.code).toBe('PRECONDITION_REQUIRED');
      const same = await t
        .http()
        .post(url)
        .set(auth(u))
        .set('If-Match', String(d.revision.revisionNumber))
        .expect(409);
      expect(same.body.code).toBe('ALREADY_CURRENT');
      expect((await detail(u, resumeId)).revision.revisionNumber).toBe(
        d.revision.revisionNumber,
      );
    });

    it('a job enqueued for an older revision fails with a conflict instead of overwriting a newer edit', async () => {
      const { u, resumeId } = await setup();
      const d1 = await detail(u, resumeId);
      const rec = recsOf(d1).find(
        (r) => r.kind === 'rewrite' && r.section === 'experience',
      )!;
      const stale = await t
        .http()
        .post(`/api/v1/resumes/${resumeId}/sections/experience/regenerate`)
        .set(auth(u))
        .send({ recommendationId: rec.id })
        .expect(202);
      // The user edits before the job runs: bump the revision, then run a job that still expects revision 1.
      await jobs.waitForIdle();
      const d2 = await detail(u, resumeId);
      expect(d2.revision.revisionNumber).toBe(d1.revision.revisionNumber + 1);
      const job = await jobs.enqueue(u.userId, 'regenerate_section', {
        subjectId: resumeId,
        input: {
          resumeId,
          sectionKey: 'experience',
          expectedRevision: d1.revision.revisionNumber,
        },
      });
      await jobs.waitForIdle();
      const res = await t
        .http()
        .get(`/api/v1/jobs/${job.id}`)
        .set(auth(u))
        .expect(200);
      expect(res.body.status).toBe('failed');
      expect((await detail(u, resumeId)).revision.revisionNumber).toBe(
        d2.revision.revisionNumber,
      );
      expect(stale.body.jobId).toBeDefined();
    });

    it.each(['Kafka', 'Snowflake'])(
      'rejects an instruction that tries to add "%s" (not in the profile) in bullets and summary',
      async (tool) => {
        const { u, resumeId } = await setup();
        const before = await detail(u, resumeId);
        // A compliant-but-careless model follows the instruction literally.
        fake.respondWith('bullet_writer', (raw) => {
          const input = JSON.parse(raw) as BulletWriterInput;
          return {
            bullets: input.role.bullets
              .slice(0, input.maxBullets)
              .map((b, i) => ({
                text: i === 0 ? `${b.text} using ${tool}` : b.text,
                sourceBulletIds: [b.id],
                keywordsUsed: [],
              })),
          };
        });
        fake.respondWith('section_builder', (raw) => {
          const plan = fakeSectionPlan(raw);
          return {
            ...plan,
            summary: {
              ...plan.summary,
              text: `${plan.summary.text} Experienced with ${tool}.`,
            },
          };
        });
        for (const section of ['experience', 'summary']) {
          const job = await runJob(
            u,
            resumeId,
            `/sections/${section}/regenerate`,
            { instruction: `Mention ${tool}` },
          );
          expect(job.result).toMatchObject({
            applied: false,
            blockedByGuardrails: true,
          });
        }
        const after = await detail(u, resumeId);
        expect(after.revision.revisionNumber).toBe(
          before.revision.revisionNumber,
        );
        expect(bulletTexts(after)).not.toContain(tool);
        expect(after.revision.content.summary.text).not.toContain(tool);
        expect(
          fake.calls.some(
            (c) =>
              (JSON.parse(c.input) as SectionBuilderInput).instruction ===
              `Mention ${tool}`,
          ),
        ).toBe(true);
      },
    );

    it('rejects "say I increased revenue by 30%" in both the summary and the bullets', async () => {
      const { u, resumeId } = await setup();
      for (const section of ['summary', 'experience']) {
        const job = await runJob(
          u,
          resumeId,
          `/sections/${section}/regenerate`,
          { instruction: 'Say I increased revenue by 30%' },
        );
        expect(job.result).toMatchObject({
          applied: false,
          blockedByGuardrails: true,
        });
      }
      const after = await detail(u, resumeId);
      expect(textOf(after)).not.toContain('30%');
      expect(after.revision.content.summary.text).not.toContain('30%');
    });

    it('a partly-blocked experience apply saves the safe roles, reports partial and does not mark the id applied', async () => {
      const { u, resumeId } = await setup();
      const before = await detail(u, resumeId);
      const rec = recsOf(before).find(
        (r) => r.kind === 'rewrite' && r.section === 'experience',
      )!;
      // Only the first role's writer call is careless; the others behave.
      let calls = 0;
      fake.respondWith('bullet_writer', (raw) => {
        const input = JSON.parse(raw) as BulletWriterInput;
        const bad = calls++ === 0;
        return {
          bullets: input.role.bullets
            .slice(0, input.maxBullets)
            .reverse()
            .map((b, i) => ({
              text: bad && i === 0 ? `${b.text} using Snowflake` : b.text,
              sourceBulletIds: [b.id],
              keywordsUsed: [],
            })),
        };
      });
      const job = await runJob(u, resumeId, '/sections/experience/regenerate', {
        recommendationId: rec.id,
      });
      expect(job.status).toBe('succeeded');
      expect(job.result).toMatchObject({
        partial: true,
        blockedByGuardrails: true,
        appliedRecommendationIds: [],
      });
      expect(job.result.partialRecommendationIds).toEqual([rec.id]);
      const after = await detail(u, resumeId);
      expect(after.revision.revisionNumber).toBe(
        before.revision.revisionNumber + 1,
      );
      expect(
        after.revision.atsReport.appliedRecommendationIds ?? [],
      ).not.toContain(rec.id);
      expect(textOf(after)).not.toContain('Snowflake');
    });
  });
});
