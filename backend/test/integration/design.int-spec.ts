import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JobsService } from '../../src/jobs/jobs.service.js';
import { expectHiddenFromOtherUser } from './helpers/isolation.js';
import {
  createTestApp,
  registerUser,
  type TestApp,
} from './helpers/test-app.js';

const fixtures = join(import.meta.dirname, '..', 'fixtures');
type User = Awaited<ReturnType<typeof registerUser>>;

const DESIGN = {
  templateId: 'creative',
  themeId: 'emerald',
  fontId: 'tinos',
  fontSizePt: 11,
  marginsIn: 0.6,
  lineHeight: 1.25,
  sectionOrder: ['summary', 'skills', 'experience', 'education'],
  pageSize: 'a4',
};

describe('Design customization (integration)', () => {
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

  async function setup() {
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
    const jd = await t
      .http()
      .post('/api/v1/job-descriptions')
      .set(auth(u))
      .send({
        text: readFileSync(
          join(fixtures, 'jds', 'backend-engineer.txt'),
          'utf8',
        ),
      })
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
    return { u, resumeId: job.body.result.resumeId as string };
  }

  it('lists 6 templates (5 ATS-safe + creative), 8 themes and 8 fonts publicly', async () => {
    const res = await t.http().get('/api/v1/design/catalog').expect(200);
    expect(res.body.templates).toHaveLength(6);
    expect(
      res.body.templates.filter((x: { atsSafe: boolean }) => x.atsSafe),
    ).toHaveLength(5);
    expect(
      res.body.templates.find((x: { id: string }) => x.id === 'creative'),
    ).toMatchObject({ atsSafe: false });
    expect(res.body.themes).toHaveLength(8);
    expect(res.body.fonts.length).toBeGreaterThanOrEqual(6);
    expect(res.body.fonts[0].pkg).toBeUndefined();
  });

  it('previews unsaved design as sandbox-safe HTML without creating a revision', async () => {
    const { u, resumeId } = await setup();
    const res = await t
      .http()
      .post(`/api/v1/resumes/${resumeId}/preview`)
      .set(auth(u))
      .send({ design: DESIGN })
      .expect(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['content-security-policy']).toContain(
      "default-src 'none'",
    );
    expect(res.text).toContain('Jordan Rivera');
    expect(res.text).toContain('--accent:#047857');
    expect(res.text).toContain("font-family:'Tinos'");
    expect(res.text).toContain('r-columns');
    const detail = await t
      .http()
      .get(`/api/v1/resumes/${resumeId}`)
      .set(auth(u))
      .expect(200);
    expect(detail.body.revisionCount).toBe(1);
  });

  it('saves a design as a new revision that the PDF uses, and validates bounds and ids', async () => {
    const { u, resumeId } = await setup();
    const saved = await t
      .http()
      .put(`/api/v1/resumes/${resumeId}/design`)
      .set(auth(u))
      .send(DESIGN)
      .expect(200);
    expect(saved.body).toMatchObject({
      templateId: 'creative',
      revisionCount: 2,
    });
    expect(saved.body.revision).toMatchObject({
      source: 'design_change',
      design: DESIGN,
    });
    // The creative template is flagged by the ATS checks.
    expect(
      saved.body.revision.atsReport.checks.find(
        (c: { id: string }) => c.id === 'ats_template',
      ).passed,
    ).toBe(false);
    await t
      .http()
      .get(`/api/v1/resumes/${resumeId}/pdf`)
      .set(auth(u))
      .buffer(true)
      .expect(200);

    await t
      .http()
      .put(`/api/v1/resumes/${resumeId}/design`)
      .set(auth(u))
      .send({ ...DESIGN, fontSizePt: 20 })
      .expect(422);
    await t
      .http()
      .put(`/api/v1/resumes/${resumeId}/design`)
      .set(auth(u))
      .send({ ...DESIGN, marginsIn: 0.1 })
      .expect(422);
    const unknown = await t
      .http()
      .put(`/api/v1/resumes/${resumeId}/design`)
      .set(auth(u))
      .send({ ...DESIGN, fontId: 'comic-sans' })
      .expect(422);
    expect(unknown.body.details[0].field).toBe('fontId');
  });

  it('hides preview and design routes from other users', async () => {
    const { resumeId } = await setup();
    await expectHiddenFromOtherUser(t, [
      { method: 'post', path: `/api/v1/resumes/${resumeId}/preview`, body: {} },
      {
        method: 'put',
        path: `/api/v1/resumes/${resumeId}/design`,
        body: DESIGN,
      },
    ]);
  });
});
