import { RefreshTokenEntity } from '../../src/auth/refresh-tokens/refresh-token.entity.js';
import {
  JobHandlerRegistry,
  type JobHandler,
} from '../../src/jobs/job-handler.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import {
  createTestApp,
  registerUser,
  STRONG_PASSWORD,
  type TestApp,
} from './helpers/test-app.js';

/** Creating a JD runs a real analyze_jd job (fake analyzer), giving the account some AI activity. */
const JD_TEXT =
  'Senior Backend Engineer. Requirements: TypeScript, PostgreSQL, Kubernetes, AWS and strong communication skills for our payments platform.';

describe('Account data ownership (integration)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  describe('GET /me/export', () => {
    it('returns a downloadable JSON export with the account and every module section, without secrets', async () => {
      const user = await registerUser(t);
      await t
        .http()
        .post('/api/v1/job-descriptions')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ text: JD_TEXT })
        .expect(202);
      await t.app.get(JobsService).waitForIdle();

      const res = await t
        .http()
        .get('/api/v1/me/export')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(200);
      expect(res.headers['content-disposition']).toMatch(
        /attachment; filename="resumeforge-export-\d{4}-\d{2}-\d{2}\.json"/,
      );
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        formatVersion: 1,
        account: { id: user.userId, email: user.email },
        aiActivity: [
          expect.objectContaining({ type: 'analyze_jd', status: 'succeeded' }),
        ],
      });
      const raw = JSON.stringify(res.body);
      expect(raw).not.toMatch(/passwordHash|password_hash|scrypt/);
    });

    it('requires authentication', async () => {
      await t.http().get('/api/v1/me/export').expect(401);
    });
  });

  describe('DELETE /me', () => {
    it('rejects a wrong password and keeps the account', async () => {
      const user = await registerUser(t);
      await t
        .http()
        .delete('/api/v1/me')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ password: 'not-my-password' })
        .expect(401);
      await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email: user.email, password: STRONG_PASSWORD })
        .expect(200);
    });

    it('permanently deletes the account, its jobs and its sign-in tokens, and leaves other users alone', async () => {
      const victim = await registerUser(t);
      const bystander = await registerUser(t);
      await t
        .http()
        .post('/api/v1/job-descriptions')
        .set('Authorization', `Bearer ${victim.accessToken}`)
        .send({ text: JD_TEXT })
        .expect(202);
      await t.app.get(JobsService).waitForIdle();

      await t
        .http()
        .delete('/api/v1/me')
        .set('Authorization', `Bearer ${victim.accessToken}`)
        .send({ password: STRONG_PASSWORD })
        .expect(204);

      await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email: victim.email, password: STRONG_PASSWORD })
        .expect(401);
      await t
        .http()
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${victim.accessToken}`)
        .expect(401);
      await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', victim.cookie)
        .set('X-Requested-With', 'fetch')
        .expect(401);

      const jobsLeft = await t.dataSource.query(
        'SELECT count(*)::int AS n FROM generation_jobs WHERE user_id = $1',
        [victim.userId],
      );
      expect(jobsLeft[0].n).toBe(0);
      expect(
        await t.dataSource
          .getRepository(RefreshTokenEntity)
          .countBy({ userId: victim.userId }),
      ).toBe(0);

      await t
        .http()
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${bystander.accessToken}`)
        .expect(200);
    });
  });
});
