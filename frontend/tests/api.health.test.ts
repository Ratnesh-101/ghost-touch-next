import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WARM_INTERVAL_MS,
  WARM_SESSION_KEY,
  WARM_TIMEOUT_MS,
  isBackendWarmed,
  resetWarmGuardForTesting,
  warmBackend,
  warmBackendOncePerSession,
} from '../src/api/health';
import { SCENE_TIMEOUT_MS } from '../src/api/scene';

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}): Response {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

/** A fetch that never answers but rejects when its signal aborts, like the real one. */
function hangingFetch(): typeof fetch {
  return ((_url: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () =>
        reject(new DOMException('Aborted', 'AbortError')),
      );
    })) as typeof fetch;
}

describe('warmBackend', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_URL', '');
    resetWarmGuardForTesting();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('calls GET /api/v1/health using default base URL (same-origin)', async () => {
    vi.stubEnv('VITE_API_URL', '');
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackend({ fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/health');
    expect(init.method).toBe('GET');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(isBackendWarmed()).toBe(true);
  });

  it('uses VITE_API_URL from environment when baseUrl option is omitted (stripping trailing slashes)', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.test/');
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackend({ fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.test/api/v1/health');
    expect(init.method).toBe('GET');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(isBackendWarmed()).toBe(true);
  });

  it('uses the configured base URL when provided', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackend({ baseUrl: 'https://backend.example.com', fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://backend.example.com/api/v1/health');
  });

  it('prefers explicit baseUrl option over VITE_API_URL environment variable', async () => {
    vi.stubEnv('VITE_API_URL', 'https://env.example.test');
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackend({ baseUrl: 'https://backend.example.com', fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://backend.example.com/api/v1/health');
  });

  it('calls the health URL exactly once even if invoked twice', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));

    // Invoke twice concurrently
    await Promise.all([warmBackend({ fetchImpl }), warmBackend({ fetchImpl })]);

    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // Invoke again sequentially
    await warmBackend({ fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('swallows network errors without throwing', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Network failure'));
    await expect(warmBackend({ fetchImpl })).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('swallows non-200 HTTP responses without throwing', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ error: 'fail' }, { ok: false, status: 500 }));
    await expect(warmBackend({ fetchImpl })).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not run when isOnline returns false', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackend({ isOnline: () => false, fetchImpl });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(isBackendWarmed()).toBe(false);

    // When connection is back online, it should run
    await warmBackend({ isOnline: () => true, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(isBackendWarmed()).toBe(true);
  });

  it('times out and aborts after 60 seconds, leaving no timer behind', async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl = hangingFetch();
      const pending = warmBackend({ fetchImpl });

      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(WARM_TIMEOUT_MS);
      await pending;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('exports WARM_TIMEOUT_MS as 60 seconds', () => {
    expect(WARM_TIMEOUT_MS).toBe(60_000);
  });

  it('verifies SCENE_TIMEOUT_MS is 65 seconds', () => {
    expect(SCENE_TIMEOUT_MS).toBe(65_000);
  });
});

/** In-memory sessionStorage stand-in (the test environment is node, which has none). */
function fakeSessionStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => (data.has(k) ? (data.get(k) as string) : null),
    setItem: (k: string, v: string) => {
      data.set(k, String(v));
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
    clear: () => data.clear(),
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    get length() {
      return data.size;
    },
  } as Storage;
}

/**
 * Simulates a page reload: a fresh module instance has no in-memory guard,
 * while sessionStorage (the same stub) keeps its value.
 */
async function reloadPage(): Promise<typeof import('../src/api/health')> {
  vi.resetModules();
  return import('../src/api/health');
}

describe('warmBackendOncePerSession (sessionStorage expiry, reloads, offline)', () => {
  const T0 = 1_000_000_000_000;

  beforeEach(() => {
    vi.stubGlobal('sessionStorage', fakeSessionStorage());
    resetWarmGuardForTesting();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('records the warm-up time in sessionStorage and fires the request', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackendOncePerSession({ fetchImpl, now: () => T0, isOnline: () => true });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(WARM_SESSION_KEY)).toBe(String(T0));
  });

  it('reload within 10 minutes does not warm again', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackendOncePerSession({ fetchImpl, now: () => T0, isOnline: () => true });

    const fresh = await reloadPage();
    await fresh.warmBackendOncePerSession({
      fetchImpl,
      now: () => T0 + WARM_INTERVAL_MS - 1,
      isOnline: () => true,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(WARM_SESSION_KEY)).toBe(String(T0));
  });

  it('warms again once the stored timestamp is 10 minutes old (expiry)', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackendOncePerSession({ fetchImpl, now: () => T0, isOnline: () => true });

    const fresh = await reloadPage();
    const later = T0 + WARM_INTERVAL_MS;
    await fresh.warmBackendOncePerSession({ fetchImpl, now: () => later, isOnline: () => true });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sessionStorage.getItem(WARM_SESSION_KEY)).toBe(String(later));
  });

  it('ignores a legacy "1" value from the old flag and warms', async () => {
    sessionStorage.setItem(WARM_SESSION_KEY, '1');
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackendOncePerSession({ fetchImpl, now: () => T0, isOnline: () => true });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('offline: does not record the timestamp and does not fetch', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackendOncePerSession({ fetchImpl, now: () => T0, isOnline: () => false });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(WARM_SESSION_KEY)).toBeNull();
    expect(isBackendWarmed(() => T0)).toBe(false);
  });

  it('offline then online: the next load still warms and records', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    await warmBackendOncePerSession({ fetchImpl, now: () => T0, isOnline: () => false });

    const fresh = await reloadPage();
    await fresh.warmBackendOncePerSession({
      fetchImpl,
      now: () => T0 + 1_000,
      isOnline: () => true,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(WARM_SESSION_KEY)).toBe(String(T0 + 1_000));
  });
});
