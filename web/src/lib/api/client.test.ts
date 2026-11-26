import { ApiClient, filenameFromDisposition } from './client';
import { ApiError } from './errors';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const session = { accessToken: 'new-token', expiresIn: 900, user: { id: 'u1', email: 'a@b.co', createdAt: '' } };

describe('ApiClient', () => {
  it('sends the bearer token and X-Requested-With header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true }));
    const client = new ApiClient({ baseUrl: 'http://api', fetch: fetchMock });
    client.setAccessToken('t1');
    await client.get('/me');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(url).toBe('http://api/me');
    expect(headers.get('Authorization')).toBe('Bearer t1');
    expect(headers.get('X-Requested-With')).toBe('fetch');
    expect(init.credentials).toBe('include');
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { code: 'UNAUTHORIZED', message: 'x' }))
      .mockResolvedValueOnce(json(200, session))
      .mockResolvedValueOnce(json(200, { id: 'u1' }));
    const client = new ApiClient({ baseUrl: 'http://api', fetch: fetchMock });
    client.setAccessToken('expired');
    await expect(client.get('/me')).resolves.toEqual({ id: 'u1' });
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://api/auth/refresh');
    expect(new Headers((fetchMock.mock.calls[2]?.[1] as RequestInit).headers).get('Authorization')).toBe('Bearer new-token');
  });

  it('shares a single refresh between concurrent 401s', async () => {
    let refreshCalls = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 10));
        return json(200, session);
      }
      const auth = new Headers(init?.headers).get('Authorization');
      return auth === 'Bearer new-token' ? json(200, { url }) : json(401, { code: 'UNAUTHORIZED', message: 'x' });
    });
    const client = new ApiClient({ baseUrl: 'http://api', fetch: fetchMock as unknown as typeof fetch });
    client.setAccessToken('expired');
    await Promise.all([client.get('/a'), client.get('/b'), client.get('/c')]);
    expect(refreshCalls).toBe(1);
  });

  it('calls onUnauthenticated and throws ApiError when refresh fails', async () => {
    const onUnauthenticated = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { code: 'UNAUTHORIZED', message: 'Unauthorized' }))
      .mockResolvedValueOnce(json(401, { code: 'UNAUTHORIZED', message: 'expired' }));
    const client = new ApiClient({ baseUrl: 'http://api', fetch: fetchMock, onUnauthenticated });
    await expect(client.get('/me')).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthenticated).toHaveBeenCalledOnce();
  });

  it('does not refresh for anonymous requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(401, { code: 'UNAUTHORIZED', message: 'Invalid email or password' }));
    const client = new ApiClient({ baseUrl: 'http://api', fetch: fetchMock });
    await expect(client.post('/auth/login', {}, { anonymous: true })).rejects.toMatchObject({ statusCode: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('parses validation details into field errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json(422, { code: 'VALIDATION_FAILED', message: 'Validation failed', details: [{ field: 'email', message: 'bad' }] }));
    const client = new ApiClient({ baseUrl: 'http://api', fetch: fetchMock });
    const error = await client.post('/x', {}, { anonymous: true }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).fieldErrors()).toEqual({ email: 'bad' });
  });
});

describe('filenameFromDisposition', () => {
  it.each([
    ['attachment; filename=Jordan_Rivera_PayCo.pdf', 'Jordan_Rivera_PayCo.pdf'],
    ['attachment; filename="My Resume.pdf"', 'My Resume.pdf'],
    ["attachment; filename=\"Jose.pdf\"; filename*=UTF-8''Jos%C3%A9.pdf", 'José.pdf'],
    [null, null],
  ])('%s → %s', (header, expected) => {
    expect(filenameFromDisposition(header)).toBe(expected);
  });
});
