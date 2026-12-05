export interface AuthSessionInfo {
  userId: string;
  displayName: string;
  csrfToken: string;
  expiresAt: number;
}

let cachedSession: AuthSessionInfo | null = null;
let sessionPromise: Promise<AuthSessionInfo | null> | null = null;

/**
 * Fetches or bootstraps an HttpOnly server session and caches only the per-session
 * CSRF token in memory (never in localStorage).
 */
export async function ensureAuthSession(): Promise<AuthSessionInfo | null> {
  if (cachedSession && cachedSession.expiresAt > Date.now() + 30_000) {
    return cachedSession;
  }
  if (sessionPromise) {
    return sessionPromise;
  }

  sessionPromise = (async () => {
    try {
      const res = await fetch('/api/auth/session', {
        method: 'GET',
        credentials: 'same-origin'
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.userId && data.csrfToken) {
        cachedSession = {
          userId: String(data.userId),
          displayName: String(data.displayName || ''),
          csrfToken: String(data.csrfToken),
          expiresAt: Number(data.expiresAt || Date.now() + 3600_000)
        };
        return cachedSession;
      }
      return null;
    } catch {
      return null;
    } finally {
      sessionPromise = null;
    }
  })();

  return sessionPromise;
}

export function getCachedSession(): AuthSessionInfo | null {
  return cachedSession;
}

export async function updateServerDisplayName(displayName: string): Promise<AuthSessionInfo | null> {
  const session = await ensureAuthSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.csrfToken) headers['X-CSRF-Token'] = session.csrfToken;
  try {
    const res = await fetch('/api/auth/session', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ displayName })
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.userId && data.csrfToken) {
      cachedSession = {
        userId: String(data.userId),
        displayName: String(data.displayName || displayName),
        csrfToken: String(data.csrfToken),
        expiresAt: Number(data.expiresAt || Date.now() + 3600_000)
      };
      return cachedSession;
    }
    return null;
  } catch {
    return null;
  }
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers || {});
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const session = await ensureAuthSession();
    if (session?.csrfToken) {
      headers.set('X-CSRF-Token', session.csrfToken);
    }
  }
  return fetch(input, {
    ...init,
    credentials: 'same-origin',
    headers
  });
}
