import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LoggerService } from '@nestjs/common';
import JSZip from 'jszip';
import { FakeAgentRunner } from '../../src/ai/ports/fake-agent-runner.js';
import { JobError } from '../../src/jobs/job-handler.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import {
  createTestApp,
  registerUser,
  STRONG_PASSWORD,
  type TestApp,
} from './helpers/test-app.js';

const fixtures = join(import.meta.dirname, '..', 'fixtures');
type User = Awaited<ReturnType<typeof registerUser>>;

/** Captures everything the app logs, at every level. */
class CapturingLogger implements LoggerService {
  readonly lines: string[] = [];
  private push = (...args: unknown[]) =>
    this.lines.push(
      args
        .map((a) =>
          a instanceof Error ? `${a.message}\n${a.stack}` : String(a),
        )
        .join(' '),
    );
  log = this.push;
  error = this.push;
  warn = this.push;
  debug = this.push;
  verbose = this.push;
  fatal = this.push;
}

describe('Security pass (integration)', () => {
  let t: TestApp;
  let jobs: JobsService;
  let fake: FakeAgentRunner;
  const logger = new CapturingLogger();

  beforeAll(async () => {
    t = await createTestApp({
      STORAGE_DIR: join(import.meta.dirname, '..', '..', 'storage-test'),
    });
    t.app.useLogger(logger);
    jobs = t.app.get(JobsService);
    fake = t.app.get(FakeAgentRunner);
  });

  afterEach(() => fake.reset());

  afterAll(async () => {
    await t.close();
  });

  const auth = (u: User) => ({ Authorization: `Bearer ${u.accessToken}` });

  it('never logs PII: emails, names, passwords, tokens or resume text — even when jobs fail', async () => {
    const u = await registerUser(t);
    await t
      .http()
      .post('/api/v1/auth/login')
      .send({ email: u.email, password: 'wrong-password-123' })
      .expect(401);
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

    // Failure paths with PII-bearing error messages must still log only codes/ids.
    fake.respondWith(
      'jd_analyzer',
      () =>
        new Error(
          'jordan.rivera@example.com Jordan Rivera Cut API p95 latency',
        ),
    );
    await t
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
    fake.respondWith(
      'resume_parser',
      () =>
        new JobError('AI_FAILED', 'jordan.rivera@example.com in the message'),
    );
    await t
      .http()
      .post(`/api/v1/uploads/${up.body.subjectId}/reparse`)
      .set(auth(u))
      .expect(409);
    await jobs.waitForIdle();
    await t
      .http()
      .post('/api/v1/profile/experiences')
      .set(auth(u))
      .send({ company: 'x' })
      .expect(422);

    const all = logger.lines.join('\n');
    for (const secret of [
      u.email,
      'jordan.rivera@example.com',
      'Jordan Rivera',
      'Cut API p95 latency',
      STRONG_PASSWORD,
      'wrong-password-123',
      u.accessToken,
    ]) {
      expect(all).not.toContain(secret);
    }
    expect(all).toContain('AI_FAILED');
  });

  it.each([
    ['an empty file', Buffer.alloc(0), 'empty.pdf'],
    ['random bytes named .pdf', randomBytes(4096), 'random.pdf'],
    [
      'a PDF header with garbage',
      Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(4096)]),
      'broken.pdf',
    ],
    ['a script named .docx', Buffer.from('#!/bin/sh\nrm -rf /\n'), 'evil.docx'],
  ])('rejects %s cleanly (4xx, never 500)', async (_label, data, name) => {
    const u = await registerUser(t);
    const res = await t
      .http()
      .post('/api/v1/uploads')
      .set(auth(u))
      .attach('file', data, name);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(res.body.code).toBeDefined();
  });

  it('rejects a zip that is not a real DOCX, and a missing file field', async () => {
    const u = await registerUser(t);
    const zip = new JSZip();
    zip.file(
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    );
    zip.file('word/document.xml', '<not-xml');
    const fakeDocx = await zip.generateAsync({ type: 'nodebuffer' });
    const res = await t
      .http()
      .post('/api/v1/uploads')
      .set(auth(u))
      .attach('file', fakeDocx, 'cv.docx');
    expect([415, 422]).toContain(res.status);
    await t
      .http()
      .post('/api/v1/uploads')
      .set(auth(u))
      .attach('other', Buffer.from('x'), 'x.pdf')
      .expect((r) => {
        expect(r.status).toBeGreaterThanOrEqual(400);
        expect(r.status).toBeLessThan(500);
      });
  });

  it('rejects tampered JWTs (alg none, wrong signature, garbage)', async () => {
    const u = await registerUser(t);
    const [header, payload] = u.accessToken.split('.');
    const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${payload}.`;
    const wrongSig = `${header}.${payload}.${Buffer.from('forged').toString('base64url')}`;
    const otherSub = `${header}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload!, 'base64url').toString()), sub: '00000000-0000-4000-8000-000000000000' })).toString('base64url')}.${u.accessToken.split('.')[2]}`;
    for (const token of [
      none,
      wrongSig,
      otherSub,
      'garbage',
      `${u.accessToken}x`,
    ]) {
      await t
        .http()
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
    }
  });

  it('requires authentication on every protected route', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const routes: Array<[string, string]> = [
      ['get', '/api/v1/me'],
      ['get', '/api/v1/me/export'],
      ['delete', '/api/v1/me'],
      ['get', '/api/v1/profile'],
      ['patch', '/api/v1/profile'],
      ['post', '/api/v1/profile/skills'],
      ['get', '/api/v1/uploads'],
      ['post', '/api/v1/uploads'],
      ['get', `/api/v1/jobs/${id}`],
      ['get', '/api/v1/job-descriptions'],
      ['post', '/api/v1/job-descriptions'],
      ['get', '/api/v1/resumes'],
      ['post', '/api/v1/resumes'],
      ['get', `/api/v1/resumes/${id}/pdf`],
      ['post', `/api/v1/resumes/${id}/preview`],
      ['get', `/api/v1/resumes/compare?a=${id}&b=${id}`],
      ['post', '/api/v1/auth/logout-all'],
      ['patch', '/api/v1/auth/password'],
    ];
    for (const [method, path] of routes) {
      const res = await (
        t.http() as unknown as Record<
          string,
          (p: string) => Promise<{ status: number }>
        >
      )[method]!(path);
      expect({ path, status: res.status }).toEqual({ path, status: 401 });
    }
    // Public by design.
    await t.http().get('/api/v1/design/catalog').expect(200);
  });
});
