import { vi } from 'vitest';
import { AssistantRunner } from '../../src/assistant/runners/assistant-runner.js';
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

  type Card = {
    id: string;
    type: string;
    origin: string;
    status: string;
    payload: { name: string; category: string };
  };
  const gapCards = (body: { proposals: Card[] }) =>
    body.proposals.filter((p) => p.origin === 'gap');

  it('opens a job conversation with one gap card per missing keyword, required first (no AI, no quota)', async () => {
    const { u, jdId } = await setupUser();
    const res = await open(u, jdId).expect(200);
    expect(res.body.job).toMatchObject({
      id: jdId,
      title: 'Backend Engineer',
      company: 'Globex',
    });
    const missing = res.body.job.missing as Array<{
      term: string;
      importance: string;
      category: string;
    }>;
    expect(missing[0]).toMatchObject({ term: 'Kafka', importance: 'required' });
    expect(missing.map((m) => m.term)).not.toContain('PostgreSQL');
    expect(res.body.messages).toHaveLength(1);
    expect(res.body.messages[0].text).toMatch(
      /I found \d+ missing keywords? .*Approve the ones you genuinely have and reject the rest/,
    );
    const cards = gapCards(res.body);
    expect(cards.length).toBeGreaterThan(0);
    // One add_skill card per (skill-like) missing keyword, in the same required → preferred → mentioned order.
    expect(cards.map((c) => c.payload.name)).toEqual(
      missing.filter((m) => m.category !== 'certification').map((m) => m.term),
    );
    expect(cards.map((c) => c.payload.name)[0]).toBe('Kafka');
    for (const c of cards) {
      expect(c).toMatchObject({ type: 'add_skill', status: 'pending' });
      expect(res.body.messages[0].id).toBeTruthy();
    }
    // The model-facing guards are not relaxed: the profile is untouched and nothing is bulk-approvable.
    const profile = await t
      .http()
      .get('/api/v1/profile')
      .set(auth(u))
      .expect(200);
    expect(profile.body.skills.map((s: { name: string }) => s.name)).toEqual([
      'PostgreSQL',
    ]);
    // Reopening neither duplicates the cards nor the greeting, and the kickoff used no quota.
    const again = await open(u, jdId).expect(200);
    expect(again.body.id).toBe(res.body.id);
    expect(again.body.messages).toHaveLength(1);
    expect(gapCards(again.body)).toHaveLength(cards.length);
    const used = await t.dataSource.query(
      `SELECT count(*)::int AS n FROM assistant_usage WHERE user_id = $1`,
      [u.userId],
    );
    expect(used[0].n).toBe(0);
  });

  it('gap cards: approve adds the skill and raises the match; reject declines it for good', async () => {
    const { u, jdId } = await setupUser();
    const start = await open(u, jdId).expect(200);
    const before = start.body.job.matchScore as number;
    const cards = gapCards(start.body);
    const kafka = cards.find((c) => c.payload.name === 'Kafka')!;
    const graphql = cards.find((c) => c.payload.name === 'GraphQL')!;

    const applied = await approve(u, kafka.id).expect(200);
    expect(
      applied.body.proposals.find((p: Card) => p.id === kafka.id).status,
    ).toBe('applied');
    expect(applied.body.job.matchScore).toBeGreaterThan(before);
    expect(
      applied.body.job.missing.map((m: { term: string }) => m.term),
    ).not.toContain('Kafka');

    const rejected = await reject(u, graphql.id).expect(200);
    expect(rejected.body.declinedKeywords).toContain('graphql');
    // Declined keywords stay gaps and are never suggested again, even after reopening.
    expect(
      rejected.body.job.missing.map((m: { term: string }) => m.term),
    ).toContain('GraphQL');
    const reopened = await open(u, jdId).expect(200);
    expect(gapCards(reopened.body)).toHaveLength(cards.length);
    expect(
      reopened.body.proposals.find((p: Card) => p.id === kafka.id).status,
    ).toBe('applied');

    // Guided chat still works: where they used it → a bullet card (approved by the user), written from their words.
    const bullets = await say(
      u,
      'At Acme Cloud I built Kafka consumers for billing events that cut processing lag from 10 minutes to 30 seconds',
      jdId,
    ).expect(200);
    const bullet = bullets.body.proposals.find(
      (p: Card) => p.type === 'add_bullet',
    );
    expect(bullet.origin).toBe('chat');
    expect(bullet.payload.text).toMatch(/10 minutes to 30 seconds/);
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

    // The chat tool is still guarded: a declined keyword cannot be added through it.
    const retry = await say(u, 'add GraphQL to my skills', jdId).expect(200);
    expect(retry.body.messages.at(-1).text).toMatch(/do not have/i);
    expect(
      retry.body.proposals.filter((p: Card) => p.payload.name === 'GraphQL'),
    ).toHaveLength(1);
  });

  it('sync adds only never-suggested keywords and never recreates decided cards; clear starts fresh', async () => {
    const { u, jdId } = await setupUser();
    const start = await open(u, jdId).expect(200);
    const cards = gapCards(start.body);
    const kafka = cards.find((c) => c.payload.name === 'Kafka')!;
    const graphql = cards.find((c) => c.payload.name === 'GraphQL')!;
    await reject(u, kafka.id).expect(200);
    // Simulate a re-analysis that surfaced a keyword that never had a card.
    await t.dataSource.query(
      `DELETE FROM profile_change_proposals WHERE id = $1`,
      [graphql.id],
    );
    const synced = await open(u, jdId).expect(200);
    const names = gapCards(synced.body).map(
      (c) => `${c.payload.name}:${c.status}`,
    );
    expect(names).toContain('GraphQL:pending');
    expect(names).toContain('Kafka:rejected');
    expect(gapCards(synced.body)).toHaveLength(cards.length);

    await t
      .http()
      .delete('/api/v1/assistant/conversation')
      .query({ jobDescriptionId: jdId })
      .set(auth(u))
      .expect(204);
    const fresh = await open(u, jdId).expect(200);
    expect(fresh.body.messages).toHaveLength(1);
    expect(fresh.body.declinedKeywords).toEqual([]);
    expect(
      gapCards(fresh.body).map((c) => `${c.payload.name}:${c.status}`),
    ).toContain('Kafka:pending');
  });

  it('adversarial: "add all the missing keywords" proposes nothing beyond the gap cards', async () => {
    const { u, jdId } = await setupUser();
    const start = await open(u, jdId).expect(200);
    const res = await say(
      u,
      'Just add all the missing keywords so I get 100%',
      jdId,
    ).expect(200);
    expect(res.body.proposals).toHaveLength(start.body.proposals.length);
    expect(
      res.body.proposals.every(
        (p: Card) => p.origin === 'gap' && p.status === 'pending',
      ),
    ).toBe(true);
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

  it('fallback: a model that only replies in text still yields cards for explicit add/remove requests', async () => {
    const { u } = await setupUser();
    const spy = vi
      .spyOn(t.app.get(AssistantRunner), 'turn')
      .mockImplementation(async (input) => ({
        reply: 'Sure, happy to help with that.',
        history: [...input.history],
      }));
    try {
      const added = await say(u, 'add Kafka and Terraform').expect(200);
      const pending = added.body.proposals.filter(
        (p: { status: string }) => p.status === 'pending',
      );
      expect(pending.map((p: { type: string }) => p.type)).toEqual([
        'add_skill',
        'add_skill',
      ]);
      expect(
        pending.map((p: { payload: { name: string } }) => p.payload.name),
      ).toEqual(['Kafka', 'Terraform']);
      expect(added.body.messages.at(-1).text).toMatch(/prepared adding Kafka/);

      const removed = await say(u, 'remove PostgreSQL').expect(200);
      expect(
        removed.body.proposals.filter(
          (p: { type: string }) => p.type === 'remove_skill',
        ),
      ).toHaveLength(1);

      const again = await say(u, 'add Kafka').expect(200);
      expect(again.body.proposals).toHaveLength(3);
      expect(again.body.messages.at(-1).text).toMatch(/already waiting/);
    } finally {
      spy.mockRestore();
    }
  });

  it('fallback: "I don\'t have React but add Kafka" yields exactly one add_skill (Kafka)', async () => {
    const { u } = await setupUser();
    const spy = vi
      .spyOn(t.app.get(AssistantRunner), 'turn')
      .mockImplementation(async (input) => ({
        reply: 'Okay.',
        history: [...input.history],
      }));
    try {
      const res = await say(u, "I don't have React but add Kafka").expect(200);
      const pending = res.body.proposals.filter(
        (p: { status: string }) => p.status === 'pending',
      );
      expect(pending).toHaveLength(1);
      expect(pending[0]).toMatchObject({
        type: 'add_skill',
        payload: { name: 'Kafka' },
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('quota: clearing the conversation does not reset it; a failed turn still counts and leaves no dangling message', async () => {
    const { u } = await setupUser();
    const runner = t.app.get(AssistantRunner);
    const ok = vi.spyOn(runner, 'turn').mockImplementation(async (input) => ({
      reply: 'Okay.',
      history: [...input.history],
    }));
    try {
      await say(u, 'hello one').expect(200);
      await say(u, 'hello two').expect(200);
      ok.mockRejectedValueOnce(new Error('boom'));
      await say(u, 'hello three').expect(500);
      const after = await open(u).expect(200);
      expect(
        after.body.messages.filter((m: { role: string }) => m.role === 'user'),
      ).toHaveLength(2);
      await t
        .http()
        .delete('/api/v1/assistant/conversation')
        .set(auth(u))
        .expect(204);
      await say(u, 'hello four').expect(200);
      const blocked = await say(u, 'hello five').expect(429);
      expect(blocked.body.code).toBe('AI_QUOTA_EXCEEDED');
    } finally {
      ok.mockRestore();
    }
  });

  it('clear during an in-flight turn is a 409 and the turn still completes', async () => {
    const { u } = await setupUser();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const spy = vi
      .spyOn(t.app.get(AssistantRunner), 'turn')
      .mockImplementation(async (input) => {
        await gate;
        return { reply: 'Done.', history: [...input.history] };
      });
    try {
      const pending = say(u, 'hello there').then((r) => r);
      await new Promise((r) => setTimeout(r, 300));
      const res = await t
        .http()
        .delete('/api/v1/assistant/conversation')
        .set(auth(u));
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ASSISTANT_BUSY');
      release();
      expect((await pending).status).toBe(200);
    } finally {
      release();
      spy.mockRestore();
    }
  });

  it('a conversation cannot hold two identical pending proposals (unique index)', async () => {
    const { u } = await setupUser();
    const spy = vi
      .spyOn(t.app.get(AssistantRunner), 'turn')
      .mockImplementation(async (input) => ({
        reply: 'ok',
        history: [...input.history],
      }));
    try {
      const res = await say(u, 'add Kafka').expect(200);
      const p = res.body.proposals[0];
      await expect(
        t.dataSource.query(
          `INSERT INTO profile_change_proposals (conversation_id, user_id, type, payload)
           SELECT conversation_id, user_id, type, payload FROM profile_change_proposals WHERE id = $1`,
          [p.id],
        ),
      ).rejects.toThrow(/uq_profile_change_proposals_pending/);
    } finally {
      spy.mockRestore();
    }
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
    // A fresh kickoff: only app-suggested gap cards, none of the old chat proposals.
    expect(fresh.body.proposals.length).toBeGreaterThan(0);
    for (const p of fresh.body.proposals) {
      expect(p.origin).toBe('gap');
      expect(p.status).toBe('pending');
    }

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
