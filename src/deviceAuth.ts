const api = 'https://api.service-kp.com';
// Public client identifiers used by the reference desktop client. An IPK
// cannot keep a client secret confidential. These are not user credentials.
const client = { client_id: 'xbmc', client_secret: 'cgg3gtifu46urtfp2zp1nqtba0k2ezxh' };
const storageKey = 'kinowatch.session.v1';

export type Session = { access: string; refresh: string; expiresAt: number };
type Reply = Record<string, unknown>;

export class OAuthError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super('OAuth request rejected');
  }
}

export async function oauth(path: 'device' | 'token', params: Record<string, string>, signal: AbortSignal): Promise<Reply> {
  const query = new URLSearchParams({ ...client, ...params });
  const response = await fetch(`${api}/oauth2/${path}?${query}`, {
    method: 'POST', credentials: 'omit', cache: 'no-store', signal,
  });
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' && body.error) {
    throw new OAuthError(body.error, response.status);
  }
  if (!response.ok || !body || typeof body !== 'object' || Array.isArray(body)) {
    throw new OAuthError('', response.status);
  }
  return body as Reply;
}

export function positiveSeconds(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function parseSession(body: Reply): Session {
  if (typeof body.access_token !== 'string' || !body.access_token || typeof body.refresh_token !== 'string' || !body.refresh_token) {
    throw new Error('Invalid token response');
  }
  const duration = positiveSeconds(body.expires_in, 0);
  return { access: body.access_token, refresh: body.refresh_token, expiresAt: duration ? Date.now() + duration * 1000 : 0 };
}

function readSession(): Session | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    return value && typeof value.access === 'string' && value.access && typeof value.refresh === 'string' && value.refresh && typeof value.expiresAt === 'number' ? value : null;
  } catch { return null; }
}

let current = readSession();
let generation = 0;
const listeners = new Set<() => void>();
let pending: { generation: number; promise: Promise<Session> } | undefined;

export function loadSession() { return current; }
export function sessionRevision() { return generation; }

export function subscribeSession(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function save(session: Session | null) {
  current = session;
  try {
    if (session) localStorage.setItem(storageKey, JSON.stringify(session));
    else localStorage.removeItem(storageKey);
  } finally {
    for (const listener of listeners) listener();
  }
}

export function storeSession(session: Session | null) {
  generation++;
  save(session);
}

export class SignInRequired extends Error {}
export class SessionRefreshFailed extends Error {}

function requireSession(expectedGeneration: number): Session {
  if (!current || generation !== expectedGeneration) throw new SignInRequired();
  return current;
}

async function renew(session: Session, expectedGeneration: number): Promise<Session> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const reply = await oauth('token', { grant_type: 'refresh_token', refresh_token: session.refresh }, controller.signal);
    const next = parseSession(reply);
    requireSession(expectedGeneration);
    try {
      save(next);
      console.info('[OAuth] Сессия продлена и сохранена.');
    } catch { console.warn('[OAuth] Не удалось сохранить обновлённую сессию на ТВ'); }
    return next;
  } catch (error) {
    requireSession(expectedGeneration);
    if (error instanceof OAuthError && error.status < 500 && error.status !== 429 &&
      (['invalid_grant', 'invalid_token', 'invalid_refresh_token', 'expired_token'].includes(error.code) ||
        (!error.code && error.status === 401))) {
      try { storeSession(null); }
      catch { console.warn('[OAuth] Не удалось удалить локальные данные сессии'); }
      throw new SignInRequired();
    }
    throw new SessionRefreshFailed();
  } finally {
    clearTimeout(timeout);
  }
}

async function refresh(used: Session, expectedGeneration: number): Promise<Session> {
  const latest = requireSession(expectedGeneration);
  if (pending?.generation === expectedGeneration) return pending.promise;
  if (latest !== used) return latest; // Another request has already rotated the pair.
  const promise = renew(latest, expectedGeneration);
  pending = { generation: expectedGeneration, promise };
  try { return await promise; }
  finally { if (pending?.promise === promise) pending = undefined; }
}

export async function withSession(request: (session: Session) => Promise<Response>): Promise<Response> {
  const expectedGeneration = generation;
  let session = requireSession(expectedGeneration);
  if (pending?.generation === expectedGeneration || (session.expiresAt > 0 && session.expiresAt <= Date.now() + 60_000)) {
    session = await refresh(session, expectedGeneration);
  }
  requireSession(expectedGeneration);
  const response = await request(session);
  requireSession(expectedGeneration);
  if (response.status !== 401) return response;
  // The rejected response will not be used; do not retain its stream.
  void response.body?.cancel().catch(() => {});
  const next = await refresh(session, expectedGeneration);
  requireSession(expectedGeneration);
  const retried = await request(next);
  requireSession(expectedGeneration);
  return retried;
}

export function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const timer = window.setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    function stop() { window.clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }
    signal.addEventListener('abort', stop, { once: true });
  });
}