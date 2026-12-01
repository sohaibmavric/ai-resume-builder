import { registerUser, type TestApp } from './test-app.js';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

/**
 * Constitution VI / SC-008: another user must get 404 (never 403, never data) for every route of a resource.
 * Call with a resource created by user A; asserts each request as a fresh user B is a 404.
 */
export async function expectHiddenFromOtherUser(
  t: TestApp,
  requests: Array<{ method: Method; path: string; body?: unknown }>,
): Promise<void> {
  const intruder = await registerUser(t);
  for (const { method, path, body } of requests) {
    let req = t
      .http()
      [method](path)
      .set('Authorization', `Bearer ${intruder.accessToken}`);
    if (body !== undefined) req = req.send(body as object);
    const res = await req;
    if (res.status !== 404) {
      throw new Error(
        `Expected 404 for ${method.toUpperCase()} ${path} as another user, got ${res.status}`,
      );
    }
  }
}
