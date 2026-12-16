import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSession, SessionRefreshFailed, SignInRequired, storeSession, withSession, type Session } from '../src/deviceAuth';

const initial = { access: 'old', refresh: 'refresh-old', expiresAt: 0 };
const tokenPair = () => Response.json({ access_token: 'new', refresh_token: 'refresh-new', expires_in: 3600 });
let persisted: string | null;

beforeEach(() => {
  vi.stubGlobal('localStorage', {
    setItem: (_: string, value: string) => { persisted = value; },
    removeItem: () => { persisted = null; },
  });
  storeSession(initial);
});
afterEach(() => vi.unstubAllGlobals());

function mockRefresh(fn = vi.fn(async () => tokenPair())) {
  vi.stubGlobal('fetch', fn);
  return fn;
}

const ok = () => Promise.resolve(new Response(null, { status: 200 }));
const unauthorized = () => new Response(null, { status: 401 });

describe('session renewal', () => {
  it('uses a current access token without refreshing', async () => {
    const refresh = mockRefresh();
    const request = vi.fn(ok);
    expect((await withSession(request)).status).toBe(200);
    expect(request).toHaveBeenCalledWith(initial);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshes near expiry once for concurrent requests and persists the rotated pair', async () => {
    storeSession({ ...initial, expiresAt: Date.now() + 10_000 });
    const refresh = mockRefresh();
    const request = vi.fn(ok);
    await Promise.all([withSession(request), withSession(request)]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ access: 'new' }));
    expect(JSON.parse(persisted!)).toEqual(expect.objectContaining({ access: 'new', refresh: 'refresh-new' }));
  });

  it('refreshes after 401 and never retries the request more than once', async () => {
    const refresh = mockRefresh();
    const request = vi.fn(async () => unauthorized());
    expect((await withSession(request)).status).toBe(401);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ access: 'new' }));
  });

  it('uses an already rotated pair when an older request later receives 401', async () => {
    const refresh = mockRefresh();
    let deliverOld!: (response: Response) => void;
    const oldResponse = new Promise<Response>(resolve => { deliverOld = resolve; });
    const late = withSession(session => session === initial ? oldResponse : ok());
    await withSession(async session => session === initial ? unauthorized() : ok());
    deliverOld(unauthorized());
    expect((await late).status).toBe(200);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each([429, 503])('retains the session on transient HTTP %s', async status => {
    mockRefresh(vi.fn(async () => Response.json({ error: 'temporarily_unavailable' }, { status })));
    await expect(withSession(async () => unauthorized())).rejects.toBeInstanceOf(SessionRefreshFailed);
    expect(loadSession()).toEqual(initial);
    expect(JSON.parse(persisted!)).toEqual(initial);
  });

  it('retains the session after a network error', async () => {
    mockRefresh(vi.fn(async () => { throw new TypeError('network'); }));
    await expect(withSession(async () => unauthorized())).rejects.toBeInstanceOf(SessionRefreshFailed);
    expect(loadSession()).toEqual(initial);
  });

  it('removes the session on explicit refresh rejection', async () => {
    mockRefresh(vi.fn(async () => Response.json({ error: 'invalid_grant' }, { status: 400 })));
    await expect(withSession(async () => unauthorized())).rejects.toBeInstanceOf(SignInRequired);
    expect(loadSession()).toBeNull();
    expect(persisted).toBeNull();
  });

  it('does not restore credentials after logout during a refresh', async () => {
    let finish!: (response: Response) => void;
    mockRefresh(vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
    storeSession({ ...initial, expiresAt: Date.now() });
    const request = vi.fn((_session: Session) => ok());
    const result = withSession(request);
    storeSession(null);
    finish(tokenPair());
    await expect(result).rejects.toBeInstanceOf(SignInRequired);
    expect(request).not.toHaveBeenCalled();
    expect(persisted).toBeNull();
  });
});
