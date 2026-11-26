import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JobsService } from '../../src/jobs/jobs.service.js';
import { loadPdfText } from '../../src/uploads/text-extractor.js';
import { expectHiddenFromOtherUser } from './helpers/isolation.js';
import {
  createTestApp,
  registerUser,
  type TestApp,
} from './helpers/test-app.js';

const fixtures = join(import.meta.dirname, '..', 'fixtures');
const jdText = readFileSync(
  join(fixtures, 'jds', 'backend-engineer.txt'),
  'utf8',
);
type User = Awaited<ReturnType<typeof registerUser>>;

describe('Versions & application tracking (integration)', () => {
  let t: TestApp;
  let jobs: JobsService;

  beforeAll(async () => {
    t = await createTestApp({
      STORAGE_DIR: join(import.meta.dirname, '..', '..', 'storage-test'),
    });
    jobs = t.app.get(JobsService);
  });

  afterAll(async () => {
    await t.close();
  });

  const auth = (u: User) => ({ Authorization: `Bearer ${u.accessToken}` });

  async function userWithProfile() {
    const u = await registerUser(t);
    const up = await t
      .http()
      .post('/api/v1/uploads')
      .set(auth(u))
      .attach(
        'file',
        readFileSync(join(fixtures, 'resumes', 'sample-swe.pdf')),
        'r.pdf',
      )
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
    return u;
  }

  async function generate(u: User, company: string, text = jdText) {
    const jd = await t
      .http()
      .post('/api/v1/job-descriptions')
      .set(auth(u))
      .send({ text: `${text}\n${company}`, company, title: 'Backend Engineer' })
      .expect(202);
    await jobs.waitForIdle();
    const gen = await t
      .http()
      .post('/api/v1/resumes')
      .set(auth(u))
      .send({ jobDescriptionId: jd.body.subjectId })
      .expect(202);
    await jobs.waitForIdle();
    const job = await t
      .http()
      .get(`/api/v1/jobs/${gen.body.jobId}`)
      .set(auth(u))
      .expect(200);
    return job.body.result.resumeId as string;
  }

  it('searches by company, role or name across several versions', async () => {
    const u = await userWithProfile();
    await generate(u, 'PayCo');
    await generate(u, 'Globex');
    await generate(u, 'Initech');
    const all = await t.http().get('/api/v1/resumes').set(auth(u)).expect(200);
    expect(all.body).toHaveLength(3);
    const globex = await t
      .http()
      .get('/api/v1/resumes?q=glob')
      .set(auth(u))
      .expect(200);
    expect(
      globex.body.map(
        (r: { jobDescription: { company: string } }) =>
          r.jobDescription.company,
      ),
    ).toEqual(['Globex']);
    const special = await t
      .http()
      .get('/api/v1/resumes?q=%25')
      .set(auth(u))
      .expect(200);
    expect(special.body).toEqual([]);
  });

  it('duplicates into an independent copy', async () => {
    const u = await userWithProfile();
    const id = await generate(u, 'PayCo');
    await t
      .http()
      .patch(`/api/v1/resumes/${id}`)
      .set(auth(u))
      .send({ applicationStatus: 'applied' })
      .expect(200);
    const copy = await t
      .http()
      .post(`/api/v1/resumes/${id}/duplicate`)
      .set(auth(u))
      .expect(201);
    expect(copy.body).toMatchObject({
      name: 'PayCo – Backend Engineer (copy)',
      applicationStatus: 'draft',
      revisionCount: 1,
    });
    expect(copy.body.revision).toMatchObject({
      revisionNumber: 1,
      source: 'duplicate',
    });
    expect(copy.body.id).not.toBe(id);

    // Editing the copy leaves the original untouched.
    const bullet = copy.body.revision.content.sections.find(
      (s: { kind: string }) => s.kind === 'experience',
    ).items[0].bullets[0];
    await t
      .http()
      .patch(`/api/v1/resumes/${copy.body.id}/bullets/${bullet.id}`)
      .set(auth(u))
      .send({ action: 'edit', text: 'Edited only in the copy' })
      .expect(200);
    const original = await t
      .http()
      .get(`/api/v1/resumes/${id}`)
      .set(auth(u))
      .expect(200);
    expect(JSON.stringify(original.body.revision.content)).not.toContain(
      'Edited only in the copy',
    );
    expect(original.body.applicationStatus).toBe('applied');
  });

  it('compares two revisions of a resume and two different resumes', async () => {
    const u = await userWithProfile();
    const id = await generate(u, 'PayCo');
    const first = await t
      .http()
      .get(`/api/v1/resumes/${id}`)
      .set(auth(u))
      .expect(200);
    const bullet = first.body.revision.content.sections.find(
      (s: { kind: string }) => s.kind === 'experience',
    ).items[0].bullets[0];
    await t
      .http()
      .patch(`/api/v1/resumes/${id}/bullets/${bullet.id}`)
      .set(auth(u))
      .send({
        action: 'edit',
        text: 'Reduced API p95 latency by 40% with Redis',
      })
      .expect(200);
    const design = {
      ...first.body.revision.design,
      templateId: 'modern',
      themeId: 'teal',
    };
    const second = await t
      .http()
      .put(`/api/v1/resumes/${id}/design`)
      .set(auth(u))
      .send(design)
      .expect(200);

    const cmp = await t
      .http()
      .get(
        `/api/v1/resumes/compare?a=${first.body.revision.id}&b=${second.body.revision.id}`,
      )
      .set(auth(u))
      .expect(200);
    expect(cmp.body.a).toMatchObject({ revisionNumber: 1, resumeId: id });
    expect(cmp.body.b).toMatchObject({
      revisionNumber: 3,
      templateId: 'modern',
    });
    const exp = cmp.body.sections.find(
      (s: { key: string }) => s.key === 'experience',
    );
    expect(exp.onlyInA).toContain(bullet.text);
    expect(exp.onlyInB).toContain('Reduced API p95 latency by 40% with Redis');
    expect(
      cmp.body.design.map((d: { field: string }) => d.field).sort(),
    ).toEqual(['templateId', 'themeId']);
    expect(typeof cmp.body.scoreDelta).toBe('number');

    const other = await generate(u, 'Globex');
    const otherDetail = await t
      .http()
      .get(`/api/v1/resumes/${other}`)
      .set(auth(u))
      .expect(200);
    const cross = await t
      .http()
      .get(
        `/api/v1/resumes/compare?a=${second.body.revision.id}&b=${otherDetail.body.revision.id}`,
      )
      .set(auth(u))
      .expect(200);
    expect(cross.body.b.resumeId).toBe(other);
  });

  it('re-downloads an old revision exactly as saved after the profile changed (US5-4)', async () => {
    const u = await userWithProfile();
    const id = await generate(u, 'PayCo');
    const first = await t
      .http()
      .get(`/api/v1/resumes/${id}`)
      .set(auth(u))
      .expect(200);
    await t
      .http()
      .patch('/api/v1/profile')
      .set(auth(u))
      .send({ headline: 'Principal Platform Engineer' })
      .expect(200);
    const pdf = await t
      .http()
      .get(`/api/v1/resumes/${id}/pdf?revisionId=${first.body.revision.id}`)
      .set(auth(u))
      .buffer(true)
      .expect(200);
    const text = await loadPdfText(new Uint8Array(pdf.body as Buffer));
    expect(text).toContain('Senior Backend Engineer');
    expect(text).not.toContain('Principal Platform Engineer');
  });

  it("hides other users' revisions from compare and duplicate", async () => {
    const owner = await userWithProfile();
    const id = await generate(owner, 'PayCo');
    const detail = await t
      .http()
      .get(`/api/v1/resumes/${id}`)
      .set(auth(owner))
      .expect(200);
    const rev = detail.body.revision.id;
    await expectHiddenFromOtherUser(t, [
      { method: 'post', path: `/api/v1/resumes/${id}/duplicate` },
      { method: 'get', path: `/api/v1/resumes/compare?a=${rev}&b=${rev}` },
    ]);
  });
});
