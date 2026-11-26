import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FakeAgentRunner } from '../../src/ai/ports/fake-agent-runner.js';
import { JobError } from '../../src/jobs/job-handler.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import { UploadsService } from '../../src/uploads/uploads.service.js';
import { expectHiddenFromOtherUser } from './helpers/isolation.js';
import {
  createTestApp,
  registerUser,
  type TestApp,
} from './helpers/test-app.js';

const fixture = (name: string) =>
  readFile(join(import.meta.dirname, '..', 'fixtures', 'resumes', name));

type User = Awaited<ReturnType<typeof registerUser>>;

describe('Uploads (integration)', () => {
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

  function upload(u: User, file: string, filename = file) {
    const data = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'resumes', file));
    return t.http().post('/api/v1/uploads').set(auth(u)).attach('file', data, filename);
  }

  async function uploadAndParse(u: User, file = 'sample-swe.pdf') {
    const res = await upload(u, file).expect(202);
    await jobs.waitForIdle();
    const detail = await t
      .http()
      .get(`/api/v1/uploads/${res.body.subjectId}`)
      .set(auth(u))
      .expect(200);
    return {
      jobId: res.body.jobId as string,
      id: res.body.subjectId as string,
      detail: detail.body,
    };
  }

  it('accepts a PDF, parses it in a job and returns a reviewable draft with a merge plan', async () => {
    const u = await registerUser(t);
    const { jobId, id, detail } = await uploadAndParse(u);

    const job = await t
      .http()
      .get(`/api/v1/jobs/${jobId}`)
      .set(auth(u))
      .expect(200);
    expect(job.body).toMatchObject({
      type: 'parse_upload',
      status: 'succeeded',
      subjectId: id,
    });

    expect(detail).toMatchObject({
      status: 'parsed',
      originalFilename: 'sample-swe.pdf',
      mimeType: 'application/pdf',
    });
    expect(detail.draft.contact.fullName.value).toBe('Jordan Rivera');
    expect(detail.draft.experiences).toHaveLength(2);
    expect(detail.storageKey).toBeUndefined();
    expect(detail.extractedText).toBeUndefined();
    const kinds = new Set(
      (detail.mergePlan as Array<{ kind: string }>).map((i) => i.kind),
    );
    expect(kinds).toEqual(new Set(['added']));
  });

  it('confirms the reviewed draft into the profile, then a DOCX re-upload merges without duplicates', async () => {
    const u = await registerUser(t);
    const first = await uploadAndParse(u, 'sample-swe.pdf');
    const confirmed = await t
      .http()
      .post(`/api/v1/uploads/${first.id}/confirm`)
      .set(auth(u))
      .send({ draft: first.detail.draft, decisions: [] })
      .expect(200);
    const profile = confirmed.body.profile;
    expect(profile).toMatchObject({
      fullName: 'Jordan Rivera',
      email: 'jordan.rivera@example.com',
      headline: 'Senior Backend Engineer',
    });
    expect(profile.experiences).toHaveLength(2);
    expect(profile.experiences[0].bullets).toHaveLength(3);
    expect(profile.educations).toHaveLength(1);
    expect(profile.skills.length).toBeGreaterThanOrEqual(10);
    expect(profile.summaries[0]).toMatchObject({ isDefault: true });
    expect(profile.links).toHaveLength(2);
    expect(confirmed.body.result.added).toBeGreaterThan(0);

    const second = await uploadAndParse(u, 'sample-swe.docx');
    const plan = second.detail.mergePlan as Array<{
      key: string;
      kind: string;
    }>;
    expect(plan.filter((i) => i.kind === 'added')).toEqual([]);
    await t
      .http()
      .post(`/api/v1/uploads/${second.id}/confirm`)
      .set(auth(u))
      .send({ draft: second.detail.draft })
      .expect(200);

    const after = await t
      .http()
      .get('/api/v1/profile')
      .set(auth(u))
      .expect(200);
    expect(after.body.experiences).toHaveLength(2);
    expect(after.body.experiences[0].bullets).toHaveLength(3);
    expect(after.body.skills).toHaveLength(profile.skills.length);
    expect(after.body.links).toHaveLength(2);
  });

  it('applies the user edits and per-item decisions from the review screen', async () => {
    const u = await registerUser(t);
    const { id, detail } = await uploadAndParse(u);
    const draft = structuredClone(detail.draft);
    draft.experiences[0].title.value = 'Staff Backend Engineer';
    const decisions = [
      { key: 'experiences.1', action: 'skip' },
      { key: 'skills.0', action: 'skip' },
    ];
    const res = await t
      .http()
      .post(`/api/v1/uploads/${id}/confirm`)
      .set(auth(u))
      .send({ draft, decisions })
      .expect(200);
    expect(
      res.body.profile.experiences.map((e: { title: string }) => e.title),
    ).toEqual(['Staff Backend Engineer']);
    expect(
      res.body.profile.skills.map((s: { name: string }) => s.name),
    ).not.toContain(detail.draft.skills[0].name);
    expect(res.body.result.skipped).toBe(2);
    await t
      .http()
      .post(`/api/v1/uploads/${id}/confirm`)
      .set(auth(u))
      .send({ draft })
      .expect(409);
  });

  it('rejects an import with an unreadable date until the user fixes it', async () => {
    const u = await registerUser(t);
    const { id, detail } = await uploadAndParse(u);
    const draft = structuredClone(detail.draft);
    draft.experiences[1].startDate.value = 'sometime';
    const res = await t
      .http()
      .post(`/api/v1/uploads/${id}/confirm`)
      .set(auth(u))
      .send({ draft })
      .expect(422);
    expect(res.body.details[0].field).toBe('experiences.1');
    const profile = await t
      .http()
      .get('/api/v1/profile')
      .set(auth(u))
      .expect(200);
    expect(profile.body.experiences).toEqual([]);
  });

  it.each([
    ['scanned.pdf', 422, 'NO_TEXT'],
    ['not-a-resume.png', 415, 'UNSUPPORTED_TYPE'],
  ])('rejects %s with %i %s and stores nothing', async (file, status, code) => {
    const u = await registerUser(t);
    const res = await upload(u, file, 'resume.pdf').expect(status);
    expect(res.body.code).toBe(code);
    const list = await t.http().get('/api/v1/uploads').set(auth(u)).expect(200);
    expect(list.body).toEqual([]);
  });

  it('rejects files over 10 MB with 413', async () => {
    const u = await registerUser(t);
    const big = Buffer.concat([
      await fixture('sample-swe.pdf'),
      Buffer.alloc(10 * 1024 * 1024),
    ]);
    await t
      .http()
      .post('/api/v1/uploads')
      .set(auth(u))
      .attach('file', big, 'big.pdf')
      .expect(413);
  });

  it('marks the upload failed when the AI parser fails, and reparse recovers', async () => {
    const u = await registerUser(t);
    fake.respondWith('resume_parser', () => new JobError('AI_FAILED'));
    const failed = await uploadAndParse(u);
    expect(failed.detail).toMatchObject({
      status: 'failed',
      errorCode: 'AI_FAILED',
      mergePlan: null,
    });

    fake.reset();
    await t
      .http()
      .post(`/api/v1/uploads/${failed.id}/reparse`)
      .set(auth(u))
      .expect(202);
    await jobs.waitForIdle();
    const retried = await t
      .http()
      .get(`/api/v1/uploads/${failed.id}`)
      .set(auth(u))
      .expect(200);
    expect(retried.body.status).toBe('parsed');
  });

  it('serves the original file back, discards and deletes', async () => {
    const u = await registerUser(t);
    const { id } = await uploadAndParse(u);
    const file = await t
      .http()
      .get(`/api/v1/uploads/${id}/file`)
      .set(auth(u))
      .buffer(true)
      .expect(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toBe(
      'attachment; filename=sample-swe.pdf',
    );
    expect(
      Buffer.compare(file.body as Buffer, await fixture('sample-swe.pdf')),
    ).toBe(0);

    await t
      .http()
      .post(`/api/v1/uploads/${id}/discard`)
      .set(auth(u))
      .expect(204);
    const discarded = await t
      .http()
      .get(`/api/v1/uploads/${id}`)
      .set(auth(u))
      .expect(200);
    expect(discarded.body.status).toBe('discarded');

    await t.http().delete(`/api/v1/uploads/${id}`).set(auth(u)).expect(204);
    await t.http().get(`/api/v1/uploads/${id}`).set(auth(u)).expect(404);
  });

  it("hides another user's uploads on every route", async () => {
    const owner = await registerUser(t);
    const { id } = await uploadAndParse(owner);
    await expectHiddenFromOtherUser(t, [
      { method: 'get', path: `/api/v1/uploads/${id}` },
      { method: 'get', path: `/api/v1/uploads/${id}/file` },
      {
        method: 'post',
        path: `/api/v1/uploads/${id}/confirm`,
        body: { draft: {} },
      },
      { method: 'post', path: `/api/v1/uploads/${id}/discard` },
      { method: 'post', path: `/api/v1/uploads/${id}/reparse` },
      { method: 'delete', path: `/api/v1/uploads/${id}` },
    ]);
  });

  it('removes stored files when the account is deleted', async () => {
    const u = await registerUser(t);
    const { id } = await uploadAndParse(u);
    const [row] = await t.dataSource.query(
      'SELECT storage_key FROM resume_uploads WHERE id = $1',
      [id],
    );
    const storagePath = join(
      import.meta.dirname,
      '..',
      '..',
      'storage-test',
      row.storage_key,
    );
    await expect(readFile(storagePath)).resolves.toBeInstanceOf(Buffer);
    await t
      .http()
      .delete('/api/v1/me')
      .set(auth(u))
      .send({ password: 'correct-horse-battery' })
      .expect(204);
    await expect(readFile(storagePath)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('recovers uploads stuck in "parsing" after a restart, and reparse sets status before enqueue (review #6)', async () => {
    const u = await registerUser(t);
    const { id } = await uploadAndParse(u);
    await t.dataSource.query(`UPDATE resume_uploads SET status = 'parsing' WHERE id = $1`, [id]);
    await t.http().post(`/api/v1/uploads/${id}/reparse`).set(auth(u)).expect(409);
    await t.app.get(UploadsService).onApplicationBootstrap();
    const reset = await t.http().get(`/api/v1/uploads/${id}`).set(auth(u)).expect(200);
    expect(reset.body).toMatchObject({ status: 'failed', errorCode: 'INTERRUPTED' });
    // A parse that fails immediately must stay failed (no late "parsing" overwrite).
    fake.respondWith('resume_parser', () => new JobError('AI_FAILED'));
    await t.http().post(`/api/v1/uploads/${id}/reparse`).set(auth(u)).expect(202);
    await jobs.waitForIdle();
    const failed = await t.http().get(`/api/v1/uploads/${id}`).set(auth(u)).expect(200);
    expect(failed.body).toMatchObject({ status: 'failed', errorCode: 'AI_FAILED' });
  });
});
