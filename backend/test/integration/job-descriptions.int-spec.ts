import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FakeAgentRunner } from '../../src/ai/ports/fake-agent-runner.js';
import { JobError } from '../../src/jobs/job-handler.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import { expectHiddenFromOtherUser } from './helpers/isolation.js';
import {
  createTestApp,
  registerUser,
  type TestApp,
} from './helpers/test-app.js';

const jdText = readFileSync(
  join(import.meta.dirname, '..', 'fixtures', 'jds', 'backend-engineer.txt'),
  'utf8',
);
type User = Awaited<ReturnType<typeof registerUser>>;

describe('Job descriptions (integration)', () => {
  let t: TestApp;
  let jobs: JobsService;
  let fake: FakeAgentRunner;

  beforeAll(async () => {
    t = await createTestApp();
    jobs = t.app.get(JobsService);
    fake = t.app.get(FakeAgentRunner);
  });

  afterEach(() => fake.reset());

  afterAll(async () => {
    await t.close();
  });

  const auth = (u: User) => ({ Authorization: `Bearer ${u.accessToken}` });

  async function createJd(u: User, text = jdText) {
    const res = await t
      .http()
      .post('/api/v1/job-descriptions')
      .set(auth(u))
      .send({
        text,
        title: 'Senior Backend Engineer',
        company: 'PayCo',
        url: 'https://payco.example/jobs/1',
      })
      .expect(202);
    await jobs.waitForIdle();
    return res.body.subjectId as string;
  }

  it('analyzes a JD and scores it against the profile (gaps reported, nothing invented)', async () => {
    const u = await registerUser(t);
    await t
      .http()
      .post('/api/v1/profile/skills')
      .set(auth(u))
      .send({ name: 'TypeScript', category: 'technical' })
      .expect(201);
    await t
      .http()
      .post('/api/v1/profile/skills')
      .set(auth(u))
      .send({ name: 'Postgres', category: 'tool' })
      .expect(201);
    const id = await createJd(u);

    const res = await t
      .http()
      .get(`/api/v1/job-descriptions/${id}`)
      .set(auth(u))
      .expect(200);
    expect(res.body).toMatchObject({
      analysisStatus: 'done',
      title: 'Senior Backend Engineer',
      company: 'PayCo',
      roleTitle: 'Senior Backend Engineer',
    });
    expect(res.body.analysis.keywords.length).toBeGreaterThan(10);
    const matched = res.body.match.matched.map((m: { term: string }) => m.term);
    const missing = res.body.match.missing.map((m: { term: string }) => m.term);
    expect(matched).toEqual(
      expect.arrayContaining(['TypeScript', 'PostgreSQL']),
    );
    expect(missing).toEqual(expect.arrayContaining(['Kubernetes', 'Kafka']));
    expect(res.body.match.score).toBeGreaterThan(0);
    expect(res.body.match.score).toBeLessThan(50);
    expect(res.body.matchScore).toBe(res.body.match.score);
  });

  it('updates the live match when the profile changes', async () => {
    const u = await registerUser(t);
    const id = await createJd(u);
    const before = await t
      .http()
      .get(`/api/v1/job-descriptions/${id}`)
      .set(auth(u))
      .expect(200);
    await t
      .http()
      .post('/api/v1/profile/skills')
      .set(auth(u))
      .send({ name: 'Kubernetes', category: 'tool' })
      .expect(201);
    const after = await t
      .http()
      .get(`/api/v1/job-descriptions/${id}`)
      .set(auth(u))
      .expect(200);
    expect(after.body.match.score).toBeGreaterThan(before.body.match.score);
  });

  it('returns the existing JD (200) when the same text is pasted again', async () => {
    const u = await registerUser(t);
    const id = await createJd(u);
    const again = await t
      .http()
      .post('/api/v1/job-descriptions')
      .set(auth(u))
      .send({ text: `  ${jdText.toUpperCase()}  ` })
      .expect(200);
    expect(again.body.id).toBe(id);
    const list = await t
      .http()
      .get('/api/v1/job-descriptions')
      .set(auth(u))
      .expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({
      id,
      analysisStatus: 'done',
      matchScore: expect.any(Number),
    });
  });

  it('validates input', async () => {
    const u = await registerUser(t);
    await t
      .http()
      .post('/api/v1/job-descriptions')
      .set(auth(u))
      .send({ text: 'too short' })
      .expect(422);
    await t
      .http()
      .post('/api/v1/job-descriptions')
      .set(auth(u))
      .send({ text: jdText, url: 'file:///etc/passwd' })
      .expect(422);
  });

  it('records a failed analysis and recovers with reanalyze', async () => {
    const u = await registerUser(t);
    fake.respondWith('jd_analyzer', () => new JobError('AI_FAILED'));
    const id = await createJd(u);
    const failed = await t
      .http()
      .get(`/api/v1/job-descriptions/${id}`)
      .set(auth(u))
      .expect(200);
    expect(failed.body).toMatchObject({
      analysisStatus: 'failed',
      analysisError: 'AI_FAILED',
      match: null,
    });
    fake.reset();
    await t
      .http()
      .post(`/api/v1/job-descriptions/${id}/reanalyze`)
      .set(auth(u))
      .expect(202);
    await jobs.waitForIdle();
    const ok = await t
      .http()
      .get(`/api/v1/job-descriptions/${id}`)
      .set(auth(u))
      .expect(200);
    expect(ok.body.analysisStatus).toBe('done');
  });

  it('deletes, and hides JDs from other users', async () => {
    const owner = await registerUser(t);
    const id = await createJd(owner);
    await expectHiddenFromOtherUser(t, [
      { method: 'get', path: `/api/v1/job-descriptions/${id}` },
      { method: 'post', path: `/api/v1/job-descriptions/${id}/reanalyze` },
      { method: 'delete', path: `/api/v1/job-descriptions/${id}` },
    ]);
    await t
      .http()
      .delete(`/api/v1/job-descriptions/${id}`)
      .set(auth(owner))
      .expect(204);
    await t
      .http()
      .get(`/api/v1/job-descriptions/${id}`)
      .set(auth(owner))
      .expect(404);
  });
});
