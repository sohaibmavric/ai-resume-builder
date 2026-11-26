import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BulletWriterInput } from '../../src/ai/tailoring/agent-inputs.js';
import { FakeAgentRunner } from '../../src/ai/ports/fake-agent-runner.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import { expectHiddenFromOtherUser } from './helpers/isolation.js';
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

describe('Resume review & refinement (integration)', () => {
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

  const bulletsOf = (d: {
    revision: {
      content: {
        sections: Array<{ kind: string; items: Array<{ bullets: Bullet[] }> }>;
      };
    };
  }) =>
    d.revision.content.sections.find((s) => s.kind === 'experience')!.items[0]!
      .bullets;

  it('accepts, rejects (restores original) and edits bullets, each creating a new revision', async () => {
    const { u, resumeId } = await setup();
    const d1 = await detail(u, resumeId);
    const [b0, b1, b2] = bulletsOf(d1);
    expect(b0!.status).toBe('ai');
    expect(b0!.text).not.toBe(b0!.original);

    const accepted = await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/${b0!.id}`)
      .set(auth(u))
      .send({ action: 'accept' })
      .expect(200);
    expect(bulletsOf(accepted.body)[0]).toMatchObject({
      status: 'accepted',
      text: b0!.text,
    });
    expect(accepted.body.revision).toMatchObject({
      revisionNumber: 2,
      source: 'user_edit',
    });

    const rejected = await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/${b1!.id}`)
      .set(auth(u))
      .send({ action: 'reject' })
      .expect(200);
    expect(bulletsOf(rejected.body)[1]).toMatchObject({
      status: 'rejected',
      text: b1!.original,
    });

    const edited = await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/${b2!.id}`)
      .set(auth(u))
      .send({
        action: 'edit',
        text: 'Coached 4 engineers through design reviews and pairing',
      })
      .expect(200);
    expect(bulletsOf(edited.body)[2]).toMatchObject({
      status: 'edited',
      text: 'Coached 4 engineers through design reviews and pairing',
      unverified: false,
    });
    expect(edited.body.revisionCount).toBe(4);

    const revisions = await t
      .http()
      .get(`/api/v1/resumes/${resumeId}/revisions`)
      .set(auth(u))
      .expect(200);
    expect(
      revisions.body.map((r: { revisionNumber: number }) => r.revisionNumber),
    ).toEqual([4, 3, 2, 1]);

    // The PDF reflects the edit.
    const pdf = await t
      .http()
      .get(`/api/v1/resumes/${resumeId}/pdf`)
      .set(auth(u))
      .buffer(true)
      .expect(200);
    expect((pdf.body as Buffer).length).toBeGreaterThan(1000);
  });

  it('warns (unverified) when a user edit claims something the profile does not back, without blocking it', async () => {
    const { u, resumeId } = await setup();
    const [b0] = bulletsOf(await detail(u, resumeId));
    const res = await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/${b0!.id}`)
      .set(auth(u))
      .send({
        action: 'edit',
        text: 'Cut API latency by 90% for 50M users with Kafka',
      })
      .expect(200);
    expect(bulletsOf(res.body)[0]).toMatchObject({
      status: 'edited',
      unverified: true,
      text: 'Cut API latency by 90% for 50M users with Kafka',
    });
  });

  it('edits and rejects the summary through the same endpoint', async () => {
    const { u, resumeId } = await setup();
    const res = await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/summary`)
      .set(auth(u))
      .send({
        action: 'edit',
        text: 'Backend engineer focused on TypeScript and Kubernetes.',
      })
      .expect(200);
    expect(res.body.revision.content.summary).toMatchObject({
      status: 'edited',
      text: 'Backend engineer focused on TypeScript and Kubernetes.',
    });
  });

  it('rejects stale edits with 412 (If-Match) and validates input', async () => {
    const { u, resumeId } = await setup();
    const d = await detail(u, resumeId);
    const [b0] = bulletsOf(d);
    await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/${b0!.id}`)
      .set(auth(u))
      .set('If-Match', String(d.revision.revisionNumber))
      .send({ action: 'accept' })
      .expect(200);
    const stale = await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/${b0!.id}`)
      .set(auth(u))
      .set('If-Match', String(d.revision.revisionNumber))
      .send({ action: 'reject' })
      .expect(412);
    expect(stale.body.code).toBe('REVISION_CONFLICT');
    await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/${b0!.id}`)
      .set(auth(u))
      .send({ action: 'edit' })
      .expect(422);
    await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/nope`)
      .set(auth(u))
      .send({ action: 'accept' })
      .expect(404);
    await t
      .http()
      .put(`/api/v1/resumes/${resumeId}/content`)
      .set(auth(u))
      .send({ sections: 'nope' })
      .expect(422);
  });

  it('regenerates the experience section but keeps locked bullets exactly; locked sections refuse', async () => {
    const { u, resumeId } = await setup();
    const [b0, b1] = bulletsOf(await detail(u, resumeId));
    await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/${b1!.id}`)
      .set(auth(u))
      .send({
        action: 'edit',
        text: 'Directed migration of 12 services from EC2 to Kubernetes',
      })
      .expect(200);
    await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/bullets/${b1!.id}`)
      .set(auth(u))
      .send({ action: 'lock' })
      .expect(200);

    const regen = await t
      .http()
      .post(`/api/v1/resumes/${resumeId}/sections/experience/regenerate`)
      .set(auth(u))
      .expect(202);
    await jobs.waitForIdle();
    const job = await t
      .http()
      .get(`/api/v1/jobs/${regen.body.jobId}`)
      .set(auth(u))
      .expect(200);
    expect(job.body).toMatchObject({
      status: 'succeeded',
      type: 'regenerate_section',
    });

    const after = await detail(u, resumeId);
    expect(after.revision.source).toBe('section_regenerate');
    const bullets = bulletsOf(after);
    expect(bullets[1]).toMatchObject({
      id: b1!.id,
      locked: true,
      text: 'Directed migration of 12 services from EC2 to Kubernetes',
      status: 'edited',
    });
    // The regenerated (fake writer = original text) bullet replaced the AI rewrite and did not duplicate the locked source.
    expect(bullets[0]!.id).not.toBe(b0!.id);
    expect(bullets.filter((b) => b.text.includes('12 services'))).toHaveLength(
      1,
    );

    await t
      .http()
      .patch(`/api/v1/resumes/${resumeId}/sections/experience`)
      .set(auth(u))
      .send({ locked: true })
      .expect(200);
    const refused = await t
      .http()
      .post(`/api/v1/resumes/${resumeId}/sections/experience/regenerate`)
      .set(auth(u))
      .expect(409);
    expect(refused.body.code).toBe('SECTION_LOCKED');
    await t
      .http()
      .post(`/api/v1/resumes/${resumeId}/sections/skills/regenerate`)
      .set(auth(u))
      .expect(422);
  });

  it('saves full content edits and keeps older revisions downloadable unchanged', async () => {
    const { u, resumeId } = await setup();
    const d = await detail(u, resumeId);
    const content = structuredClone(d.revision.content);
    content.header.headline = 'Staff Backend Engineer';
    const saved = await t
      .http()
      .put(`/api/v1/resumes/${resumeId}/content`)
      .set(auth(u))
      .send(content)
      .expect(200);
    expect(saved.body.revision.content.header.headline).toBe(
      'Staff Backend Engineer',
    );
    const old = await t
      .http()
      .get(`/api/v1/resumes/${resumeId}/pdf?revisionId=${d.revision.id}`)
      .set(auth(u))
      .buffer(true)
      .expect(200);
    const current = await t
      .http()
      .get(`/api/v1/resumes/${resumeId}/pdf`)
      .set(auth(u))
      .buffer(true)
      .expect(200);
    expect(Buffer.compare(old.body as Buffer, current.body as Buffer)).not.toBe(
      0,
    );
  });

  it('hides edit routes from other users', async () => {
    const { u, resumeId } = await setup();
    const [b0] = bulletsOf(await detail(u, resumeId));
    await expectHiddenFromOtherUser(t, [
      {
        method: 'patch',
        path: `/api/v1/resumes/${resumeId}/bullets/${b0!.id}`,
        body: { action: 'accept' },
      },
      { method: 'put', path: `/api/v1/resumes/${resumeId}/content`, body: {} },
      {
        method: 'patch',
        path: `/api/v1/resumes/${resumeId}/sections/experience`,
        body: { locked: true },
      },
      {
        method: 'post',
        path: `/api/v1/resumes/${resumeId}/sections/experience/regenerate`,
      },
      { method: 'get', path: `/api/v1/resumes/${resumeId}/revisions` },
    ]);
  });
});
