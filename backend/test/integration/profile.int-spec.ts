import { expectHiddenFromOtherUser } from './helpers/isolation.js';
import {
  createTestApp,
  registerUser,
  type TestApp,
} from './helpers/test-app.js';

type User = Awaited<ReturnType<typeof registerUser>>;

describe('Profile (integration)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  const auth = (u: User) => ({ Authorization: `Bearer ${u.accessToken}` });

  const experience = {
    company: 'Acme Corp',
    title: 'Senior Backend Engineer',
    location: 'Remote',
    startDate: '2021-03',
    endDate: null,
    isCurrent: true,
    bullets: [
      {
        text: 'Cut API p95 latency by 40% by introducing Redis caching',
        metrics: [{ value: '40', unit: '%', context: 'p95 latency' }],
      },
      { text: 'Led migration of 12 services to Kubernetes' },
    ],
  };

  it('creates an empty profile on first GET with completeness hints', async () => {
    const u = await registerUser(t);
    const res = await t.http().get('/api/v1/profile').set(auth(u)).expect(200);
    expect(res.body).toMatchObject({
      version: 1,
      fullName: null,
      experiences: [],
      sectionOrder: [
        'summary',
        'experience',
        'skills',
        'education',
        'projects',
        'certifications',
      ],
    });
    expect(res.body.completeness.score).toBe(0);
    expect(res.body.completeness.missing).toContain('experience');
  });

  it('updates contact info and links, bumping the version', async () => {
    const u = await registerUser(t);
    const res = await t
      .http()
      .patch('/api/v1/profile')
      .set(auth(u))
      .send({
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        links: [{ label: 'GitHub', url: 'https://github.com/ada' }],
      })
      .expect(200);
    expect(res.body).toMatchObject({
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      version: 2,
    });
  });

  it('rejects non-http links and unknown fields', async () => {
    const u = await registerUser(t);
    await t
      .http()
      .patch('/api/v1/profile')
      .set(auth(u))
      .send({ links: [{ label: 'x', url: 'javascript:alert(1)' }] })
      .expect(422);
    await t
      .http()
      .patch('/api/v1/profile')
      .set(auth(u))
      .send({ userId: 'someone-else' })
      .expect(422);
  });

  it('enforces If-Match optimistic locking with 412', async () => {
    const u = await registerUser(t);
    const first = await t
      .http()
      .get('/api/v1/profile')
      .set(auth(u))
      .expect(200);
    await t
      .http()
      .patch('/api/v1/profile')
      .set(auth(u))
      .set('If-Match', String(first.body.version))
      .send({ headline: 'A' })
      .expect(200);
    const res = await t
      .http()
      .patch('/api/v1/profile')
      .set(auth(u))
      .set('If-Match', String(first.body.version))
      .send({ headline: 'B' })
      .expect(412);
    expect(res.body.code).toBe('VERSION_CONFLICT');
  });

  describe('experiences', () => {
    it('creates an experience with bullets, normalizing month dates', async () => {
      const u = await registerUser(t);
      const res = await t
        .http()
        .post('/api/v1/profile/experiences')
        .set(auth(u))
        .send(experience)
        .expect(201);
      const [exp] = res.body.experiences;
      expect(exp).toMatchObject({
        company: 'Acme Corp',
        startDate: '2021-03-01',
        datePrecision: 'month',
        isCurrent: true,
        endDate: null,
      });
      expect(exp.bullets).toHaveLength(2);
      expect(exp.bullets[0].metrics).toEqual([
        { value: '40', unit: '%', context: 'p95 latency' },
      ]);
    });

    it('requires an end date unless current, and end ≥ start', async () => {
      const u = await registerUser(t);
      const missingEnd = await t
        .http()
        .post('/api/v1/profile/experiences')
        .set(auth(u))
        .send({ ...experience, isCurrent: false, endDate: null })
        .expect(422);
      expect(missingEnd.body.details[0].field).toBe('endDate');
      const reversed = await t
        .http()
        .post('/api/v1/profile/experiences')
        .set(auth(u))
        .send({ ...experience, isCurrent: false, startDate: '2022-05', endDate: '2021-01' })
        .expect(422);
      expect(reversed.body.details[0]).toMatchObject({ field: 'endDate', message: 'End date must be after the start date' });
    });

    it('keeps bullet ids stable on update, deletes omitted bullets, adds new ones', async () => {
      const u = await registerUser(t);
      const created = await t
        .http()
        .post('/api/v1/profile/experiences')
        .set(auth(u))
        .send(experience)
        .expect(201);
      const exp = created.body.experiences[0];
      const [keep] = exp.bullets;
      const updated = await t
        .http()
        .put(`/api/v1/profile/experiences/${exp.id}`)
        .set(auth(u))
        .send({
          ...experience,
          bullets: [
            { id: keep.id, text: 'Cut API p95 latency by 40%' },
            { text: 'Mentored 4 engineers' },
          ],
        })
        .expect(200);
      const bullets = updated.body.experiences[0].bullets;
      expect(bullets).toHaveLength(2);
      expect(bullets[0]).toMatchObject({
        id: keep.id,
        text: 'Cut API p95 latency by 40%',
      });
      expect(bullets[1].id).not.toBe(exp.bullets[1].id);
    });

    it('deletes an experience (204) and 404s the second time', async () => {
      const u = await registerUser(t);
      const created = await t
        .http()
        .post('/api/v1/profile/experiences')
        .set(auth(u))
        .send(experience)
        .expect(201);
      const id = created.body.experiences[0].id;
      await t
        .http()
        .delete(`/api/v1/profile/experiences/${id}`)
        .set(auth(u))
        .expect(204);
      await t
        .http()
        .delete(`/api/v1/profile/experiences/${id}`)
        .set(auth(u))
        .expect(404);
    });
  });

  it('creates entries in every section', async () => {
    const u = await registerUser(t);
    const post = (section: string, body: object) =>
      t
        .http()
        .post(`/api/v1/profile/${section}`)
        .set(auth(u))
        .send(body)
        .expect(201);
    await post('summaries', {
      label: 'Backend',
      text: 'Backend engineer with 8 years building APIs.',
      isDefault: true,
    });
    await post('educations', {
      institution: 'MIT',
      degree: 'BSc',
      fieldOfStudy: 'Computer Science',
      endDate: '2016',
    });
    await post('skills', {
      name: 'TypeScript',
      category: 'technical',
      proficiency: 'expert',
      years: 6,
    });
    await post('certifications', {
      name: 'AWS Solutions Architect',
      issuer: 'Amazon',
      issueDate: '2023-02',
      url: 'https://aws.amazon.com',
    });
    await post('projects', {
      name: 'ResumeForge',
      bullets: ['Built an ATS-safe PDF engine'],
      skillsUsed: ['TypeScript'],
    });
    await post('items', {
      type: 'award',
      title: 'Hackathon winner',
      date: '2019',
    });
    const res = await post('items', {
      type: 'custom',
      sectionTitle: 'Speaking',
      title: 'NodeConf talk',
    });
    expect(res.body.summaries[0]).toMatchObject({ isDefault: true });
    expect(res.body.educations[0]).toMatchObject({
      institution: 'MIT',
      endDate: '2016-01-01',
    });
    expect(res.body.skills[0]).toMatchObject({ name: 'TypeScript', years: 6 });
    expect(res.body.certifications[0].issueDate).toBe('2023-02-01');
    expect(res.body.items).toHaveLength(2);
    await t
      .http()
      .post('/api/v1/profile/items')
      .set(auth(u))
      .send({ type: 'custom', title: 'No section title' })
      .expect(422);
    await t
      .http()
      .post('/api/v1/profile/unknown')
      .set(auth(u))
      .send({})
      .expect(422);
  });

  it('keeps a single default summary', async () => {
    const u = await registerUser(t);
    await t
      .http()
      .post('/api/v1/profile/summaries')
      .set(auth(u))
      .send({ label: 'A', text: 'First', isDefault: true })
      .expect(201);
    const res = await t
      .http()
      .post('/api/v1/profile/summaries')
      .set(auth(u))
      .send({ label: 'B', text: 'Second', isDefault: true })
      .expect(201);
    expect(
      res.body.summaries
        .filter((s: { isDefault: boolean }) => s.isDefault)
        .map((s: { label: string }) => s.label),
    ).toEqual(['B']);
  });

  it('rejects duplicate skills (synonyms count) with 409 DUPLICATE_SKILL', async () => {
    const u = await registerUser(t);
    await t
      .http()
      .post('/api/v1/profile/skills')
      .set(auth(u))
      .send({ name: 'Node.js', category: 'technical' })
      .expect(201);
    const res = await t
      .http()
      .post('/api/v1/profile/skills')
      .set(auth(u))
      .send({ name: 'nodejs', category: 'technical' })
      .expect(409);
    expect(res.body.code).toBe('DUPLICATE_SKILL');
  });

  it('reorders a section and validates the id set', async () => {
    const u = await registerUser(t);
    for (const name of ['Go', 'Rust', 'Python']) {
      await t
        .http()
        .post('/api/v1/profile/skills')
        .set(auth(u))
        .send({ name, category: 'technical' })
        .expect(201);
    }
    const before = await t
      .http()
      .get('/api/v1/profile')
      .set(auth(u))
      .expect(200);
    const ids = (before.body.skills as Array<{ id: string }>)
      .map((s) => s.id)
      .reverse();
    await t
      .http()
      .put('/api/v1/profile/skills/reorder')
      .set(auth(u))
      .send({ ids })
      .expect(204);
    const after = await t
      .http()
      .get('/api/v1/profile')
      .set(auth(u))
      .expect(200);
    expect(after.body.skills.map((s: { name: string }) => s.name)).toEqual([
      'Python',
      'Rust',
      'Go',
    ]);
    await t
      .http()
      .put('/api/v1/profile/skills/reorder')
      .set(auth(u))
      .send({ ids: ids.slice(1) })
      .expect(422);
  });

  it('computes completeness as the profile fills up', async () => {
    const u = await registerUser(t);
    await t
      .http()
      .patch('/api/v1/profile')
      .set(auth(u))
      .send({ fullName: 'Ada', email: 'ada@example.com', headline: 'Engineer' })
      .expect(200);
    await t
      .http()
      .post('/api/v1/profile/experiences')
      .set(auth(u))
      .send(experience)
      .expect(201);
    await t
      .http()
      .post('/api/v1/profile/educations')
      .set(auth(u))
      .send({ institution: 'MIT' })
      .expect(201);
    for (const name of ['Go', 'Rust', 'Python', 'SQL', 'Docker']) {
      await t
        .http()
        .post('/api/v1/profile/skills')
        .set(auth(u))
        .send({ name, category: 'technical' })
        .expect(201);
    }
    const res = await t.http().get('/api/v1/profile').set(auth(u)).expect(200);
    expect(res.body.completeness).toEqual({ score: 100, missing: [] });
  });

  it("hides another user's entries (404) for update and delete", async () => {
    const owner = await registerUser(t);
    const created = await t
      .http()
      .post('/api/v1/profile/experiences')
      .set(auth(owner))
      .send(experience)
      .expect(201);
    const id = created.body.experiences[0].id;
    await expectHiddenFromOtherUser(t, [
      {
        method: 'put',
        path: `/api/v1/profile/experiences/${id}`,
        body: experience,
      },
      { method: 'delete', path: `/api/v1/profile/experiences/${id}` },
    ]);
    const still = await t
      .http()
      .get('/api/v1/profile')
      .set(auth(owner))
      .expect(200);
    expect(still.body.experiences).toHaveLength(1);
  });

  it('includes the profile in the account export', async () => {
    const u = await registerUser(t);
    await t
      .http()
      .patch('/api/v1/profile')
      .set(auth(u))
      .send({ fullName: 'Export Me' })
      .expect(200);
    const res = await t
      .http()
      .get('/api/v1/me/export')
      .set(auth(u))
      .expect(200);
    expect(res.body.profile).toMatchObject({ fullName: 'Export Me' });
  });
});
