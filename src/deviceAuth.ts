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

export function loadSession(): Session | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    return value && typeof value.access === 'string' && value.access && typeof value.refresh === 'string' && value.refresh && typeof value.expiresAt === 'number' ? value : null;
  } catch { return null; }
}

export function storeSession(session: Session | null) {
  if (session) localStorage.setItem(storageKey, JSON.stringify(session));
  else localStorage.removeItem(storageKey);
}

export function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const timer = window.setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    function stop() { window.clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }
    signal.addEventListener('abort', stop, { once: true });
  });
}