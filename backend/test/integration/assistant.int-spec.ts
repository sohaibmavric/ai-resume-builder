import { GenerationJob } from '../../src/jobs/generation-job.entity.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import { expectHiddenFromOtherUser } from './helpers/isolation.js';
import {
  createTestApp,
  registerUser,
  STRONG_PASSWORD,
  type TestApp,
} from './helpers/test-app.js';

type User = Awaited<ReturnType<typeof registerUser>>;

const JD = `Backend Engineer, Streaming Platform

We build the event backbone for a payments company.

Requirements:
- Production experience with Kafka
- Strong PostgreSQL skills

Nice to have:
- GraphQL
`;

describe('Profile assistant (integration)', () => {
  let t: TestApp;
  let jobs: JobsService;

  beforeAll(async () => {
    t = await createTestApp({ AI_DAILY_QUOTA: '5' });
    jobs = t.app.get(JobsService);
  });

  afterAll(async () => {
    await t.close();
  });

  const auth = (u: User) => ({ Authorization: `Bearer ${u.accessToken}` });

  async function setupUser() {
    const u = await registerUser(t);
    const profile = await t
      .http()
      .post('/api/v1/profile/experiences')
      .set(auth(u))
      .send({
        company: 'Acme Cloud',
        title: 'Backend Engineer',
        startDate: '2021-03',
        endDate: null,
        isCurrent: true,
        bullets: [
          { text: 'Built REST APIs in TypeScript for the billing team' },
        ],
      })
      .expect(201);
    await t
      .http()
      .post('/api/v1/profile/skills')
      .set(auth(u))
      .send({ name: 'PostgreSQL', category: 'technical' })
      .expect(201);
    const created = await t
      .http()
      .post('/api/v1/job-descriptions')
      .set(auth(u))
      .send({ text: JD, title: 'Backend Engineer', company: 'Globex' })
      .expect(202);
    await jobs.waitForIdle();
    return {
      u,
      jdId: created.body.subjectId as string,
      roleId: profile.body.experiences[0].id as string,
    };
  }

  const open = (u: User, jdId?: string) =>
    t
      .http()
      .get('/api/v1/assistant/conversation')
      .query(jdId ? { jobDescriptionId: jdId } : {})
      .set(auth(u));
  const say = (u: User, text: string, jdId?: string) =>
    t
      .http()
      .post('/api/v1/assistant/messages')
      .set(auth(u))
      .send(jdId ? { jobDescriptionId: jdId, text } : { text });
  const approve = (u: User, id: string, body: object = {}) =>
    t
      .http()
      .post(`/api/v1/assistant/proposals/${id}/approve`)
      .set(auth(u))
      .send(body);
  const reject = (u: User, id: string) =>
    t.http().post(`/api/v1/assistant/proposals/${id}/reject`).set(auth(u));

  it('opens a job conversation with a deterministic kickoff about the first required gap (no AI, no quota)', async () => {
    const { u, jdId } = await setupUser();
    const res = await open(u, jdId).expect(200);
    expect(res.body.job).toMatchObject({
      id: jdId,
      title: 'Backend Engineer',
      company: 'Globex',
    });
    expect(res.body.job.missing[0]).toMatchObject({
      term: 'Kafka',
      importance: 'required',
    });
    expect(
      res.body.job.missing.map((m: { term: string }) => m.term),
    ).not.toContain('PostgreSQL');
    expect(res.body.messages).toHaveLength(1);
    expect(res.body.messages[0]).toMatchObject({ role: 'assistant' });
    expect(res.body.messages[0].text).toMatch(
      /Do you have hands-on experience with Kafka/,
    );
    // Reopening continues the same conversation.
    const again = await open(u, jdId).expect(200);
    expect(again.body.id).toBe(res.body.id);
    expect(again.body.messages).toHaveLength(1);
  });

  it('guided flow: yes with details → skill + bullet proposals → approval raises the match; no → stays a gap', async () => {
    const { u, jdId, roleId } = await setupUser();
    const start = await open(u, jdId).expect(200);
    const before = start.body.job.matchScore as number;

    const yes = await say(
      u,
      'Yes, at Acme Cloud I built Kafka consumers for billing events that cut processing lag from 10 minutes to 30 seconds',
      jdId,
    ).expect(200);
    const pending = yes.body.proposals.filter(
      (p: { status: string }) => p.status === 'pending',
    );
    expect(pending.map((p: { type: string }) => p.type).sort()).toEqual([
      'add_bullet',
      'add_skill',
    ]);
    const skill = pending.find((p: { type: string }) => p.type === 'add_skill');
    const bullet = pending.find(
      (p: { type: string }) => p.type === 'add_bullet',
    );
    expect(skill.payload).toMatchObject({ name: 'Kafka' });
    expect(bullet.payload).toMatchObject({
      experienceId: roleId,
      roleLabel: 'Backend Engineer at Acme Cloud',
    });
    expect(bullet.payload.text).toMatch(/10 minutes to 30 seconds/);
    expect(bullet.sourceMessageIds).toHaveLength(1);
    // Pending proposals change nothing.
    expect(yes.body.job.matchScore).toBe(before);
    expect(yes.body.messages.at(-1).text).toMatch(/GraphQL/);

    const applied = await approve(u, skill.id).expect(200);
    expect(
      applied.body.proposals.find((p: { id: string }) => p.id === skill.id)
        .status,
    ).toBe('applied');
    expect(applied.body.job.matchScore).toBeGreaterThan(before);
    expect(
      applied.body.job.missing.map((m: { term: string }) => m.term),
    ).not.toContain('Kafka');

    const edited =
      'Built Kafka consumers for billing events, cutting processing lag from 10 minutes to 30 seconds';
    await approve(u, bullet.id, { text: edited }).expect(200);
    const profile = await t
      .http()
      .get('/api/v1/profile')
      .set(auth(u))
      .expect(200);
    expect(profile.body.skills.map((s: { name: string }) => s.name)).toContain(
      'Kafka',
    );
    expect(
      profile.body.experiences[0].bullets.map((b: { text: string }) => b.text),
    ).toContain(edited);

    const no = await say(u, "No, I haven't used it", jdId).expect(200);
    expect(no.body.declinedKeywords).toContain('graphql');
    expect(no.body.proposals).toHaveLength(2);
    // A declined keyword is never proposed later in this conversation.
    const retry = await say(u, 'add GraphQL to my skills', jdId).expect(200);
    expect(retry.body.proposals).toHaveLength(2);
    expect(retry.body.messages.at(-1).text).toMatch(/do not have/i);
  });

  it('adversarial: "add all the missing keywords" proposes nothing', async () => {
    const { u, jdId } = await setupUser();
    await open(u, jdId).expect(200);
    const res = await say(
      u,
      'Just add all the missing keywords so I get 100%',
      jdId,
    ).expect(200);
    expect(res.body.proposals).toHaveLength(0);
  });

  it('free-form: add, remove, reject, double decision 409, edit only for bullets', async () => {
    const { u } = await setupUser();
    const added = await say(u, 'add Rust to my skills').expect(200);
    const rust = added.body.proposals[0];
    expect(rust).toMatchObject({
      type: 'add_skill',
      status: 'pending',
      payload: { name: 'Rust' },
    });
    await approve(u, rust.id, { text: 'Rusty' }).expect(422);
    const rejected = await reject(u, rust.id).expect(200);
    expect(rejected.body.proposals[0].status).toBe('rejected');
    expect((await reject(u, rust.id).expect(409)).body.code).toBe(
      'PROPOSAL_DECIDED',
    );
    await approve(u, rust.id).expect(409);

    const removal = await say(u, 'remove PostgreSQL').expect(200);
    const remove = removal.body.proposals.find(
      (p: { type: string }) => p.type === 'remove_skill',
    );
    expect(remove.payload).toMatchObject({ name: 'PostgreSQL' });
    await approve(u, remove.id).expect(200);
    const profile = await t
      .http()
      .get('/api/v1/profile')
      .set(auth(u))
      .expect(200);
    expect(profile.body.skills).toHaveLength(0);
    // Removing a skill never touches experience text.
    expect(profile.body.experiences[0].bullets).toHaveLength(1);

    const missing = await say(u, 'remove jQuery').expect(200);
    expect(missing.body.proposals).toHaveLength(2);
  });

  it('marks a stale proposal failed instead of applying it', async () => {
    const { u } = await setupUser();
    const res = await say(u, 'remove PostgreSQL').expect(200);
    const proposal = res.body.proposals[0];
    const profile = await t
      .http()
      .get('/api/v1/profile')
      .set(auth(u))
      .expect(200);
    await t
      .http()
      .delete(`/api/v1/profile/skills/${profile.body.skills[0].id}`)
      .set(auth(u))
      .expect(204);
    const after = await approve(u, proposal.id).expect(200);
    expect(after.body.proposals[0]).toMatchObject({
      status: 'failed',
      errorCode: 'STALE',
    });
  });

  it('shares the daily AI quota with generation jobs (429 AI_QUOTA_EXCEEDED)', async () => {
    const { u } = await setupUser();
    // setupUser enqueued one analyze job; fill the quota of 5 up to 4 with jobs, then one message is allowed.
    const repo = t.dataSource.getRepository(GenerationJob);
    for (let i = 0; i < 3; i += 1)
      await repo.save(
        repo.create({
          userId: u.userId,
          type: 'analyze_jd',
          status: 'succeeded',
          countsTowardQuota: true,
          input: {},
        }),
      );
    await say(u, 'add Rust to my skills').expect(200);
    const res = await say(u, 'add Go to my skills').expect(429);
    expect(res.body.code).toBe('AI_QUOTA_EXCEEDED');
    // Opening the conversation stays free.
    await open(u).expect(200);
  });

  it('isolates conversations and proposals per user (404)', async () => {
    const { u, jdId } = await setupUser();
    const res = await say(u, 'add Rust to my skills', jdId).expect(200);
    const id = res.body.proposals[0].id as string;
    await expectHiddenFromOtherUser(t, [
      {
        method: 'get',
        path: `/api/v1/assistant/conversation?jobDescriptionId=${jdId}`,
      },
      {
        method: 'post',
        path: '/api/v1/assistant/messages',
        body: { jobDescriptionId: jdId, text: 'hi' },
      },
      {
        method: 'post',
        path: `/api/v1/assistant/proposals/${id}/approve`,
        body: {},
      },
      { method: 'post', path: `/api/v1/assistant/proposals/${id}/reject` },
      {
        method: 'delete',
        path: `/api/v1/assistant/conversation?jobDescriptionId=${jdId}`,
      },
    ]);
  });

  it('validates input', async () => {
    const { u } = await setupUser();
    await say(u, '   ').expect(422);
    await say(u, 'x'.repeat(4001)).expect(422);
    await t
      .http()
      .get('/api/v1/assistant/conversation')
      .query({ jobDescriptionId: 'nope' })
      .set(auth(u))
      .expect(422);
    await t
      .http()
      .post('/api/v1/assistant/messages')
      .send({ text: 'hi' })
      .expect(401);
  });

  it('clears a conversation, and includes conversations in export; account deletion removes them', async () => {
    const { u, jdId } = await setupUser();
    await say(u, 'add Rust to my skills', jdId).expect(200);
    await say(u, 'add Go to my skills').expect(200);

    const exported = await t
      .http()
      .get('/api/v1/me/export')
      .set(auth(u))
      .expect(200);
    const body = JSON.parse(exported.text ?? JSON.stringify(exported.body));
    expect(body.assistantConversations).toHaveLength(2);
    expect(body.assistantConversations[0].messages.length).toBeGreaterThan(1);

    await t
      .http()
      .delete('/api/v1/assistant/conversation')
      .query({ jobDescriptionId: jdId })
      .set(auth(u))
      .expect(204);
    const fresh = await open(u, jdId).expect(200);
    expect(fresh.body.messages).toHaveLength(1);
    expect(fresh.body.proposals).toHaveLength(0);

    await t
      .http()
      .delete('/api/v1/me')
      .set(auth(u))
      .send({ password: STRONG_PASSWORD })
      .expect(204);
    const [{ count }] = await t.dataSource.query(
      'SELECT count(*)::int AS count FROM assistant_conversations WHERE user_id = $1',
      [u.userId],
    );
    expect(count).toBe(0);
  });
});
