import {
  JobError,
  JobHandlerRegistry,
  type JobHandler,
} from '../../src/jobs/job-handler.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import { expectHiddenFromOtherUser } from './helpers/isolation.js';
import {
  createTestApp,
  registerUser,
  type TestApp,
} from './helpers/test-app.js';

/** A controllable handler registered under a type no feature module uses yet. */
class ProbeHandler implements JobHandler {
  readonly type = 'regenerate_section' as const;
  behaviour: 'succeed' | 'fail' | 'hang' = 'succeed';

  async handle(
    _job: unknown,
    ctx: { setProgress(s: string): Promise<void>; signal: AbortSignal },
  ) {
    await ctx.setProgress('probing');
    if (this.behaviour === 'fail') throw new JobError('PROBE_FAILED');
    if (this.behaviour === 'hang')
      await new Promise((r) => setTimeout(r, 5_000));
    return { ok: true };
  }
}

describe('Jobs (integration)', () => {
  let t: TestApp;
  let jobs: JobsService;
  const probe = new ProbeHandler();

  beforeAll(async () => {
    t = await createTestApp({ AI_DAILY_QUOTA: '3', JOB_TIMEOUT_MS: '300' });
    t.app.get(JobHandlerRegistry).register(probe, { replace: true });
    jobs = t.app.get(JobsService);
  });

  afterAll(async () => {
    await t.close();
  });

  async function enqueueAs(userId: string) {
    const job = await jobs.enqueue(userId, 'regenerate_section', {
      input: { n: 1 },
    });
    await jobs.waitForIdle();
    return job;
  }

  it('runs a job to success and exposes it at GET /jobs/:id', async () => {
    probe.behaviour = 'succeed';
    const user = await registerUser(t);
    const job = await enqueueAs(user.userId);
    const res = await t
      .http()
      .get(`/api/v1/jobs/${job.id}`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(res.body).toMatchObject({
      id: job.id,
      status: 'succeeded',
      result: { ok: true },
      errorCode: null,
      progress: null,
    });
  });

  it('records a stable error code on failure', async () => {
    probe.behaviour = 'fail';
    const user = await registerUser(t);
    const job = await enqueueAs(user.userId);
    const res = await t
      .http()
      .get(`/api/v1/jobs/${job.id}`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(res.body).toMatchObject({
      status: 'failed',
      errorCode: 'PROBE_FAILED',
    });
  });

  it('times out hung jobs', async () => {
    probe.behaviour = 'hang';
    const user = await registerUser(t);
    const job = await enqueueAs(user.userId);
    const view = await jobs.findForUser(user.userId, job.id);
    expect(view).toMatchObject({ status: 'failed', errorCode: 'TIMEOUT' });
  });

  it('enforces the daily AI quota with 429 AI_QUOTA_EXCEEDED', async () => {
    probe.behaviour = 'succeed';
    const user = await registerUser(t);
    for (let i = 0; i < 3; i += 1) await enqueueAs(user.userId);
    await expect(
      jobs.enqueue(user.userId, 'regenerate_section'),
    ).rejects.toMatchObject({ code: 'AI_QUOTA_EXCEEDED' });
    // Non-quota jobs still run.
    await expect(
      jobs.enqueue(user.userId, 'regenerate_section', {
        countsTowardQuota: false,
      }),
    ).resolves.toBeDefined();
    await jobs.waitForIdle();
  });

  it('hides jobs from other users (404) and 404s unknown or malformed ids', async () => {
    probe.behaviour = 'succeed';
    const owner = await registerUser(t);
    const job = await enqueueAs(owner.userId);
    await expectHiddenFromOtherUser(t, [
      { method: 'get', path: `/api/v1/jobs/${job.id}` },
    ]);
    await t
      .http()
      .get('/api/v1/jobs/00000000-0000-4000-8000-000000000000')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(404);
    await t
      .http()
      .get('/api/v1/jobs/not-a-uuid')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(422);
  });
});
