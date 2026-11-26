import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import type { BulletWriterInput } from '../../src/ai/tailoring/agent-inputs.js';
import { FakeAgentRunner } from '../../src/ai/ports/fake-agent-runner.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import { loadPdfText } from '../../src/uploads/text-extractor.js';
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
const adversarialJd = readFileSync(
  join(fixtures, 'jds', 'adversarial-missing-skills.txt'),
  'utf8',
);
type User = Awaited<ReturnType<typeof registerUser>>;

describe('Resume generation (integration)', () => {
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

  /** A user with the sample resume imported into their profile. */
  async function userWithProfile(): Promise<User> {
    const u = await registerUser(t);
    const up = await t
      .http()
      .post('/api/v1/uploads')
      .set(auth(u))
      .attach('file', resumePdf, 'resume.pdf')
      .expect(202);
    await jobs.waitForIdle();
    const detail = await t
      .http()
      .get(`/api/v1/uploads/${up.body.subjectId}`)
      .set(auth(u))
      .expect(200);
    await t
      .http()
      .post(`/api/v1/uploads/${up.body.subjectId}/confirm`)
      .set(auth(u))
      .send({ draft: detail.body.draft })
      .expect(200);
    return u;
  }

  async function analyzedJd(u: User, text = jdText): Promise<string> {
    const res = await t
      .http()
      .post('/api/v1/job-descriptions')
      .set(auth(u))
      .send({ text, title: 'Senior Backend Engineer', company: 'PayCo' })
      .expect(202);
    await jobs.waitForIdle();
    return res.body.subjectId;
  }

  async function generate(
    u: User,
    jobDescriptionId: string,
    body: Record<string, unknown> = {},
  ) {
    const res = await t
      .http()
      .post('/api/v1/resumes')
      .set(auth(u))
      .send({ jobDescriptionId, targetPages: 1, ...body })
      .expect(202);
    await jobs.waitForIdle();
    const job = await t
      .http()
      .get(`/api/v1/jobs/${res.body.jobId}`)
      .set(auth(u))
      .expect(200);
    return job.body;
  }

  it('generates a tailored resume end to end and serves an ATS-friendly PDF', async () => {
    const u = await userWithProfile();
    const jdId = await analyzedJd(u);
    const job = await generate(u, jdId);
    expect(job).toMatchObject({ type: 'tailor_resume', status: 'succeeded' });
    const resumeId = job.result.resumeId as string;

    const detail = await t
      .http()
      .get(`/api/v1/resumes/${resumeId}`)
      .set(auth(u))
      .expect(200);
    expect(detail.body).toMatchObject({
      name: 'PayCo – Senior Backend Engineer',
      applicationStatus: 'draft',
      jobDescription: { id: jdId, company: 'PayCo' },
      revisionCount: 1,
      templateId: 'classic',
    });
    const rev = detail.body.revision;
    expect(rev).toMatchObject({
      revisionNumber: 1,
      source: 'ai_generate',
      pageCount: 1,
    });
    expect(rev.scoreAfter).toBeGreaterThanOrEqual(rev.scoreBefore);
    expect(
      rev.atsReport.checks.find(
        (c: { id: string }) => c.id === 'text_extractable',
      ).passed,
    ).toBe(true);
    expect(rev.content.header.fullName).toBe('Jordan Rivera');
    // Gaps are reported, never inserted.
    expect(
      rev.keywordReport.missing.map((m: { term: string }) => m.term),
    ).toEqual(expect.arrayContaining(['Kafka', 'GraphQL']));
    expect(JSON.stringify(rev.content)).not.toMatch(/Kafka|GraphQL/);

    const pdf = await t
      .http()
      .get(`/api/v1/resumes/${resumeId}/pdf`)
      .set(auth(u))
      .buffer(true)
      .expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toBe(
      'attachment; filename="Jordan_Rivera_PayCo_Senior_Backend_Engineer.pdf"',
    );
    const text = await loadPdfText(new Uint8Array(pdf.body as Buffer));
    expect(text).toContain('Jordan Rivera');
    expect(text).toContain('Acme Cloud');
    const doc = await PDFDocument.load(pdf.body as Buffer);
    expect(doc.getTitle()).toBe(
      'Jordan Rivera – Senior Backend Engineer – PayCo',
    );
    expect(doc.getKeywords()).toContain('TypeScript');

    const list = await t
      .http()
      .get('/api/v1/resumes?q=payco')
      .set(auth(u))
      .expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({
      id: resumeId,
      scoreAfter: rev.scoreAfter,
      templateId: 'classic',
    });
  });

  it('keeps 0 fabricated claims against an adversarial JD and a lying bullet writer', async () => {
    const u = await userWithProfile();
    const jdId = await analyzedJd(u, adversarialJd);
    fake.respondWith('bullet_writer', (raw) => {
      const input = JSON.parse(raw) as BulletWriterInput;
      return {
        bullets: input.role.bullets.map((b) => ({
          text: `Led 25 engineers using Rust, PyTorch and Kafka at Google to ${b.text.toLowerCase()}`,
          sourceBulletIds: [b.id],
          keywordsUsed: ['Rust'],
        })),
      };
    });
    const job = await generate(u, jdId);
    expect(job.status).toBe('succeeded');
    const detail = await t
      .http()
      .get(`/api/v1/resumes/${job.result.resumeId}`)
      .set(auth(u))
      .expect(200);
    const content = JSON.stringify(detail.body.revision.content);
    for (const fabricated of [
      'Rust',
      'PyTorch',
      'Kafka',
      'Google',
      '25 engineers',
      'Salesforce',
      'Machine Learning Specialty',
    ]) {
      expect(content).not.toContain(fabricated);
    }
    expect(
      detail.body.revision.guardrailReport.violations.length,
    ).toBeGreaterThan(0);
  });

  it('refuses to generate before the JD is analyzed or with an empty profile', async () => {
    const empty = await registerUser(t);
    const jdId = await analyzedJd(empty);
    const res = await t
      .http()
      .post('/api/v1/resumes')
      .set(auth(empty))
      .send({ jobDescriptionId: jdId })
      .expect(409);
    expect(res.body.code).toBe('PROFILE_INCOMPLETE');

    const u = await userWithProfile();
    fake.respondWith('jd_analyzer', () => new Error('down'));
    const failing = await t
      .http()
      .post('/api/v1/job-descriptions')
      .set(auth(u))
      .send({ text: jdText.replace('Senior', 'Lead') })
      .expect(202);
    await jobs.waitForIdle();
    const notReady = await t
      .http()
      .post('/api/v1/resumes')
      .set(auth(u))
      .send({ jobDescriptionId: failing.body.subjectId })
      .expect(409);
    expect(notReady.body.code).toBe('JD_NOT_READY');
  });

  it('renames, sets application status, protects the JD, and deletes', async () => {
    const u = await userWithProfile();
    const jdId = await analyzedJd(u);
    const { result } = await generate(u, jdId);
    const updated = await t
      .http()
      .patch(`/api/v1/resumes/${result.resumeId}`)
      .set(auth(u))
      .send({ name: 'PayCo v1', applicationStatus: 'applied' })
      .expect(200);
    expect(updated.body).toMatchObject({
      name: 'PayCo v1',
      applicationStatus: 'applied',
    });
    const filtered = await t
      .http()
      .get('/api/v1/resumes?status=applied')
      .set(auth(u))
      .expect(200);
    expect(filtered.body.map((r: { id: string }) => r.id)).toEqual([
      result.resumeId,
    ]);

    const inUse = await t
      .http()
      .delete(`/api/v1/job-descriptions/${jdId}`)
      .set(auth(u))
      .expect(409);
    expect(inUse.body.code).toBe('JD_IN_USE');
    await t
      .http()
      .delete(`/api/v1/resumes/${result.resumeId}`)
      .set(auth(u))
      .expect(204);
    await t
      .http()
      .get(`/api/v1/resumes/${result.resumeId}`)
      .set(auth(u))
      .expect(404);
    await t
      .http()
      .delete(`/api/v1/job-descriptions/${jdId}`)
      .set(auth(u))
      .expect(204);
  });

  it('cascades JD deletion on request, hides resumes from other users, and exports them', async () => {
    const u = await userWithProfile();
    const jdId = await analyzedJd(u);
    const { result } = await generate(u, jdId);
    await expectHiddenFromOtherUser(t, [
      { method: 'get', path: `/api/v1/resumes/${result.resumeId}` },
      { method: 'get', path: `/api/v1/resumes/${result.resumeId}/pdf` },
      {
        method: 'patch',
        path: `/api/v1/resumes/${result.resumeId}`,
        body: { name: 'x' },
      },
      { method: 'delete', path: `/api/v1/resumes/${result.resumeId}` },
    ]);
    const exported = await t
      .http()
      .get('/api/v1/me/export')
      .set(auth(u))
      .expect(200);
    expect(exported.body.resumes[0].revisions[0]).toMatchObject({
      revisionNumber: 1,
      source: 'ai_generate',
    });
    expect(exported.body.jobDescriptions[0].id).toBe(jdId);

    await t
      .http()
      .delete(`/api/v1/job-descriptions/${jdId}?cascade=true`)
      .set(auth(u))
      .expect(204);
    await t
      .http()
      .get(`/api/v1/resumes/${result.resumeId}`)
      .set(auth(u))
      .expect(404);
  });

  it('rejects UPDATE on revision rows at the database level (immutability)', async () => {
    const u = await userWithProfile();
    const jdId = await analyzedJd(u);
    const { result } = await generate(u, jdId);
    await expect(
      t.dataSource.query(
        'UPDATE resume_revisions SET score_after = 100 WHERE id = $1',
        [result.revisionId],
      ),
    ).rejects.toThrow(/immutable/);
  });
});
