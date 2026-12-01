import {
  createTestApp,
  refreshCookie,
  registerUser,
  STRONG_PASSWORD,
  uniqueEmail,
  type TestApp,
} from './helpers/test-app.js';

describe('Auth (integration)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  describe('POST /auth/register', () => {
    it('creates the account, returns an access token and sets an httpOnly refresh cookie', async () => {
      const email = uniqueEmail();
      const res = await t
        .http()
        .post('/api/v1/auth/register')
        .send({ email, password: STRONG_PASSWORD })
        .expect(201);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.expiresIn).toBe(900);
      expect(res.body.user).toMatchObject({ email });
      expect(res.body.user.passwordHash).toBeUndefined();
      const setCookie = (res.headers['set-cookie'] as unknown as string[]).join(
        ';',
      );
      expect(setCookie).toMatch(/rt=.+HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Strict/i);
      expect(setCookie).toMatch(/Path=\/api\/v1\/auth/);
    });

    it('rejects a duplicate email with 409 (case-insensitive)', async () => {
      const { email } = await registerUser(t);
      const res = await t
        .http()
        .post('/api/v1/auth/register')
        .send({ email: email.toUpperCase(), password: STRONG_PASSWORD })
        .expect(409);
      expect(res.body).toMatchObject({ statusCode: 409, code: 'CONFLICT' });
    });

    it('rejects weak passwords and bad emails with 422 and field details', async () => {
      const res = await t
        .http()
        .post('/api/v1/auth/register')
        .send({ email: 'nope', password: 'short' })
        .expect(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      const fields = (res.body.details as { field: string }[]).map(
        (d) => d.field,
      );
      expect(fields).toEqual(expect.arrayContaining(['email', 'password']));
    });

    it('rejects a common password', async () => {
      await t
        .http()
        .post('/api/v1/auth/register')
        .send({ email: uniqueEmail(), password: 'password123' })
        .expect(422);
    });

    it('rejects unknown fields', async () => {
      await t
        .http()
        .post('/api/v1/auth/register')
        .send({
          email: uniqueEmail(),
          password: STRONG_PASSWORD,
          isAdmin: true,
        })
        .expect(422);
    });
  });

  describe('POST /auth/login', () => {
    it('signs in with correct credentials (200)', async () => {
      const { email } = await registerUser(t);
      const res = await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email, password: STRONG_PASSWORD })
        .expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(refreshCookie(res)).toBeDefined();
    });

    it('answers a wrong password and an unknown email identically (401)', async () => {
      const { email } = await registerUser(t);
      const wrong = await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email, password: 'wrong-password-123' })
        .expect(401);
      const unknown = await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email: uniqueEmail('ghost'), password: 'wrong-password-123' })
        .expect(401);
      expect(wrong.body).toEqual(unknown.body);
    });
  });

  describe('protected routes', () => {
    it('GET /me requires a bearer token', async () => {
      await t.http().get('/api/v1/me').expect(401);
    });

    it('GET /me returns the current user', async () => {
      const { accessToken, email } = await registerUser(t);
      const res = await t
        .http()
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect(res.body).toMatchObject({ email });
    });

    it('rejects a forged token', async () => {
      await t
        .http()
        .get('/api/v1/me')
        .set('Authorization', 'Bearer abc.def.ghi')
        .expect(401);
    });
  });

  describe('POST /auth/refresh', () => {
    it('requires the X-Requested-With header (CSRF defense)', async () => {
      const { cookie } = await registerUser(t);
      await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookie)
        .expect(403);
    });

    it('rotates the refresh cookie and returns a new access token', async () => {
      const { cookie } = await registerUser(t);
      const res = await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookie)
        .set('X-Requested-With', 'fetch')
        .expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      const rotated = refreshCookie(res);
      expect(rotated).toBeDefined();
      expect(rotated).not.toEqual(cookie);
    });

    it('detects reuse of a rotated token and revokes the whole family', async () => {
      const { cookie: first } = await registerUser(t);
      const r1 = await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', first)
        .set('X-Requested-With', 'fetch')
        .expect(200);
      const second = refreshCookie(r1)!;
      // Replaying the spent token = theft signal.
      await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', first)
        .set('X-Requested-With', 'fetch')
        .expect(401);
      // The legitimate successor is revoked too.
      await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', second)
        .set('X-Requested-With', 'fetch')
        .expect(401);
    });

    it('401 without a cookie', async () => {
      await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('X-Requested-With', 'fetch')
        .expect(401);
    });
  });

  describe('logout', () => {
    it('POST /auth/logout revokes the refresh token and clears the cookie', async () => {
      const { cookie } = await registerUser(t);
      const res = await t
        .http()
        .post('/api/v1/auth/logout')
        .set('Cookie', cookie)
        .set('X-Requested-With', 'fetch')
        .expect(204);
      expect(
        (res.headers['set-cookie'] as unknown as string[]).join(';'),
      ).toMatch(/rt=;/);
      await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookie)
        .set('X-Requested-With', 'fetch')
        .expect(401);
    });

    it('POST /auth/logout-all revokes every session of the user', async () => {
      const { email, accessToken, cookie: deviceA } = await registerUser(t);
      const login = await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email, password: STRONG_PASSWORD })
        .expect(200);
      const deviceB = refreshCookie(login)!;
      await t
        .http()
        .post('/api/v1/auth/logout-all')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(204);
      await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', deviceA)
        .set('X-Requested-With', 'fetch')
        .expect(401);
      await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', deviceB)
        .set('X-Requested-With', 'fetch')
        .expect(401);
    });
  });

  describe('PATCH /auth/password', () => {
    it('changes the password, signs out other sessions and old access tokens, keeps this client signed in', async () => {
      const {
        email,
        accessToken: oldAccess,
        cookie: otherDevice,
      } = await registerUser(t);
      // iat has second precision: make sure the change lands in a later second.
      await new Promise((r) => setTimeout(r, 1100));
      const res = await t
        .http()
        .patch('/api/v1/auth/password')
        .set('Authorization', `Bearer ${oldAccess}`)
        .send({
          currentPassword: STRONG_PASSWORD,
          newPassword: 'an-even-better-passphrase',
        })
        .expect(200);
      const newAccess = res.body.accessToken as string;

      await t
        .http()
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${oldAccess}`)
        .expect(401);
      await t
        .http()
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${newAccess}`)
        .expect(200);
      await t
        .http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', otherDevice)
        .set('X-Requested-With', 'fetch')
        .expect(401);
      await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email, password: STRONG_PASSWORD })
        .expect(401);
      await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email, password: 'an-even-better-passphrase' })
        .expect(200);
    });

    it('rejects a wrong current password', async () => {
      const { accessToken } = await registerUser(t);
      await t
        .http()
        .patch('/api/v1/auth/password')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          currentPassword: 'not-my-password',
          newPassword: 'an-even-better-passphrase',
        })
        .expect(401);
    });
  });
});

describe('Auth rate limiting (integration)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LOGIN_LIMIT: '3' });
  });

  afterAll(async () => {
    await t.close();
  });

  it('answers 429 after too many login attempts', async () => {
    const body = {
      email: uniqueEmail('throttle'),
      password: 'wrong-password-123',
    };
    for (let i = 0; i < 3; i += 1)
      await t.http().post('/api/v1/auth/login').send(body).expect(401);
    const res = await t
      .http()
      .post('/api/v1/auth/login')
      .send(body)
      .expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
  });
});
