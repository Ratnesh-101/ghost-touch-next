/**
 * Cloudflare Turnstile browser driver (explicit rendering, interaction-only).
 *
 * Feature is OFF unless `VITE_TURNSTILE_SITE_KEY` is configured.
 * - Loads `https://challenges.cloudflare.com/turnstile/v0/api.js` lazily only when a
 *   protected request is about to be made.
 * - Renders once into a screen-reader-reachable container (never `aria-hidden` or `display:none`)
 *   with `appearance: 'interaction-only'` and `execution: 'execute'`.
 * - Gets a fresh single-use token per request and per retry, resets after use, and gives up
 *   after 8 seconds (returning `null` so the request proceeds without a token).
 * - Never touches Turnstile when offline (`navigator.onLine === false`).
 */

import { t } from '../i18n';

export const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
export const TURNSTILE_HEADER = 'X-Turnstile-Token';
/** Per try. It covers script load, widget start and the check itself on a phone's mobile data. */
export const TURNSTILE_TIMEOUT_MS = 15_000;
export const TURNSTILE_ERROR_HEADER = 'X-Turnstile-Error';
/** When Cloudflare asks the person to act, give them time to find the control with a screen reader. */
export const TURNSTILE_INTERACTIVE_MS = 60_000;
export const TURNSTILE_CONTAINER_ID = 'gt-turnstile-container';
export const TURNSTILE_LIVE_ID = 'gt-turnstile-status';

export interface TurnstileRenderOptions {
  sitekey: string;
  appearance?: 'always' | 'execute' | 'interaction-only';
  execution?: 'render' | 'execute';
  callback?: (token: string) => void;
  'error-callback'?: (errorCode?: unknown) => void;
  'expired-callback'?: () => void;
  'timeout-callback'?: () => void;
  'before-interactive-callback'?: () => void;
}

export interface TurnstileApi {
  render: (
    container: HTMLElement | string,
    options: TurnstileRenderOptions,
  ) => string | undefined;
  execute: (
    widgetOrContainer?: string | HTMLElement,
    options?: TurnstileRenderOptions,
  ) => void;
  reset: (widgetOrContainer?: string | HTMLElement) => void;
  remove?: (widgetOrContainer?: string | HTMLElement) => void;
}

interface WindowWithTurnstile {
  turnstile?: TurnstileApi;
}

export interface TurnstileTokenOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  siteKey?: string;
}

interface TokenRunResult {
  token: string | null;
  interactiveTimedOut: boolean;
}

interface PendingRun {
  resolve: (result: TokenRunResult) => void;
  settled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  cleanupAbort: (() => void) | null;
  api: TurnstileApi;
  target: string | HTMLElement;
  interactive: boolean;
  interactiveTimedOut: boolean;
}

let scriptPromise: Promise<TurnstileApi | null> | null = null;
let containerEl: HTMLElement | null = null;
let liveEl: HTMLElement | null = null;
let widgetId: string | undefined;
let renderedSiteKey: string | null = null;
let activeRun: PendingRun | null = null;
let tokenQueue: Promise<void> = Promise.resolve();
let interactiveActive = false;
const interactiveListeners = new Set<(active: boolean) => void>();

function setInteractiveActive(active: boolean): void {
  if (interactiveActive === active) return;
  interactiveActive = active;
  for (const listener of interactiveListeners) {
    try {
      listener(active);
    } catch {
      // ignore listener errors
    }
  }
}

/** True while Cloudflare is showing an interactive check and waiting for the person to act. */
export function isTurnstileInteractive(): boolean {
  return interactiveActive;
}

/** Subscribe to Turnstile interactive check state transitions. */
export function subscribeTurnstileInteractive(
  listener: (active: boolean) => void,
): () => void {
  interactiveListeners.add(listener);
  return () => {
    interactiveListeners.delete(listener);
  };
}

/** Read configured Turnstile site key dynamically, or null when disabled. */
export function getTurnstileSiteKey(): string | null {
  const raw: unknown = import.meta.env?.['VITE_TURNSTILE_SITE_KEY'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function getWindowTurnstile(): TurnstileApi | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as WindowWithTurnstile).turnstile;
  if (
    candidate &&
    typeof candidate.render === 'function' &&
    typeof candidate.execute === 'function' &&
    typeof candidate.reset === 'function'
  ) {
    return candidate;
  }
  return null;
}

/** Why the last try gave no token, so the server log can say what went wrong on a phone. */
let lastError = '';
export function getTurnstileError(): string {
  return lastError;
}

function finishActiveRun(token: string | null): void {
  const run = activeRun;
  if (!run || run.settled) return;
  run.settled = true;
  activeRun = null;

  if (run.timer !== null) {
    clearTimeout(run.timer);
    run.timer = null;
  }
  if (run.cleanupAbort) {
    run.cleanupAbort();
    run.cleanupAbort = null;
  }
  if (run.interactive) {
    setInteractiveActive(false);
  }
  if (liveEl) {
    liveEl.textContent = '';
  }

  try {
    run.api.reset(run.target);
  } catch {
    // Ignore reset errors if widget was torn down.
  }

  run.resolve({ token, interactiveTimedOut: run.interactiveTimedOut });
}

function startScriptLoad(): Promise<TurnstileApi | null> {
  const existingApi = getWindowTurnstile();
  if (existingApi) {
    return Promise.resolve(existingApi);
  }
  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise<TurnstileApi | null>((resolve) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src^="${TURNSTILE_SCRIPT_URL}"]`,
    );
    const script = existingScript ?? document.createElement('script');

    const cleanup = (): void => {
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
    };

    const onLoad = (): void => {
      cleanup();
      const api = getWindowTurnstile();
      if (!api) {
        scriptPromise = null;
      }
      resolve(api);
    };

    const onError = (): void => {
      cleanup();
      scriptPromise = null;
      if (!existingScript && script.parentNode) {
        script.parentNode.removeChild(script);
      }
      resolve(null);
    };

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });

    if (!existingScript) {
      script.src = `${TURNSTILE_SCRIPT_URL}?render=explicit`;
      script.async = true;
      script.defer = true;
      const parent = document.head ?? document.body;
      parent.appendChild(script);
    }
  });

  return scriptPromise;
}

function waitWithDeadline<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T | null> {
  if (signal?.aborted) {
    return Promise.resolve(null);
  }
  return new Promise<T | null>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (value: T | null): void => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      signal?.removeEventListener('abort', onAbort);
      resolve(value);
    };

    const onAbort = (): void => finish(null);
    signal?.addEventListener('abort', onAbort, { once: true });

    timer = setTimeout(() => {
      finish(null);
    }, Math.max(1, timeoutMs));

    promise.then(
      (value) => finish(value),
      () => finish(null),
    );
  });
}

function ensureLiveRegion(): HTMLElement {
  if (liveEl && document.body.contains(liveEl)) {
    return liveEl;
  }
  const existing = document.getElementById(TURNSTILE_LIVE_ID);
  if (existing) {
    liveEl = existing;
    return liveEl;
  }
  const el = document.createElement('div');
  el.id = TURNSTILE_LIVE_ID;
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-atomic', 'true');
  el.style.position = 'absolute';
  el.style.width = '1px';
  el.style.height = '1px';
  el.style.overflow = 'hidden';
  el.style.clip = 'rect(0, 0, 0, 0)';
  el.style.whiteSpace = 'nowrap';
  el.style.border = '0';
  document.body.appendChild(el);
  liveEl = el;
  return el;
}

function ensureContainer(): HTMLElement {
  if (containerEl && document.body.contains(containerEl)) {
    return containerEl;
  }
  const existing = document.getElementById(TURNSTILE_CONTAINER_ID);
  if (existing) {
    containerEl = existing;
    return containerEl;
  }
  const div = document.createElement('div');
  div.id = TURNSTILE_CONTAINER_ID;
  // Position unobtrusively without hiding from screen readers (TalkBack needs access
  // whenever Cloudflare presents an interactive challenge).
  div.style.position = 'fixed';
  div.style.bottom = '16px';
  div.style.left = '50%';
  div.style.transform = 'translateX(-50%)';
  div.style.width = '300px';
  div.style.maxWidth = 'calc(100vw - 16px)';
  div.style.zIndex = '1000';
  document.body.appendChild(div);
  containerEl = div;
  return div;
}

function ensureRenderedWidget(api: TurnstileApi, siteKey: string): string | HTMLElement | null {
  const container = ensureContainer();
  ensureLiveRegion();
  if (renderedSiteKey !== siteKey && widgetId !== undefined) {
    try {
      api.remove?.(widgetId);
    } catch {
      // Ignore cleanup errors.
    }
    widgetId = undefined;
    renderedSiteKey = null;
  }

  if (renderedSiteKey === siteKey) {
    return widgetId ?? container;
  }

  try {
    widgetId = api.render(container, {
      sitekey: siteKey,
      appearance: 'interaction-only',
      execution: 'execute',
      callback: (token: string) => {
        finishActiveRun(typeof token === 'string' && token.length > 0 ? token : null);
      },
      'error-callback': (code?: unknown) => {
        lastError = `widget-${String(code ?? 'unknown').slice(0, 12)}`;
        finishActiveRun(null);
      },
      'expired-callback': () => finishActiveRun(null),
      'timeout-callback': () => {
        if (activeRun?.interactive) {
          lastError = 'interactive-timeout';
          activeRun.interactiveTimedOut = true;
        }
        finishActiveRun(null);
      },
      'before-interactive-callback': () => {
        if (!activeRun || activeRun.settled) return;
        activeRun.interactive = true;
        setInteractiveActive(true);
        if (activeRun.timer !== null) clearTimeout(activeRun.timer);
        activeRun.timer = setTimeout(() => {
          lastError = 'interactive-timeout';
          if (activeRun) {
            activeRun.interactiveTimedOut = true;
          }
          finishActiveRun(null);
        }, TURNSTILE_INTERACTIVE_MS);
        ensureLiveRegion().textContent = t('turnstile.interactive');
      },
    });
    if (widgetId === undefined && container.childElementCount === 0) {
      // render() gives nothing back when it fails: do not remember that as a working widget.
      lastError = 'render';
      return null;
    }
    renderedSiteKey = siteKey;
    return widgetId ?? container;
  } catch {
    widgetId = undefined;
    renderedSiteKey = null;
    return null;
  }
}

function executeWidget(
  api: TurnstileApi,
  target: string | HTMLElement,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<TokenRunResult> {
  if (signal?.aborted) {
    return Promise.resolve({ token: null, interactiveTimedOut: false });
  }

  return new Promise<TokenRunResult>((resolve) => {
    const onAbort = (): void => finishActiveRun(null);
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      finishActiveRun(null);
    }, Math.max(1, timeoutMs));

    activeRun = {
      resolve,
      settled: false,
      timer,
      cleanupAbort: () => signal?.removeEventListener('abort', onAbort),
      api,
      target,
      interactive: false,
      interactiveTimedOut: false,
    };

    try {
      // A widget that has already run ignores execute() until it is reset.
      api.reset(target);
      api.execute(target);
    } catch {
      finishActiveRun(null);
    }
  });
}

async function acquireFreshToken(
  siteKey: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<TokenRunResult> {
  const deadline = Date.now() + timeoutMs;
  const api = await waitWithDeadline(startScriptLoad(), timeoutMs, signal);
  if (!api || signal?.aborted) {
    if (!api && !signal?.aborted) {
      // A stalled download never fires load or error: drop it so the next try starts a new one.
      lastError = 'script';
      scriptPromise = null;
      document.querySelector(`script[src^="${TURNSTILE_SCRIPT_URL}"]`)?.remove();
    }
    return { token: null, interactiveTimedOut: false };
  }

  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    return { token: null, interactiveTimedOut: false };
  }

  const target = ensureRenderedWidget(api, siteKey);
  if (!target) {
    return { token: null, interactiveTimedOut: false };
  }

  return executeWidget(api, target, remaining, signal);
}

/** Turnstile does not run in a hidden page, which is what an app just back from the camera can be. */
function waitUntilVisible(timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  if (document.visibilityState !== 'hidden') return Promise.resolve();
  let done = (): void => {};
  const visible = new Promise<void>((resolve) => {
    done = (): void => {
      if (document.visibilityState !== 'hidden') resolve();
    };
    document.addEventListener('visibilitychange', done);
  });
  return waitWithDeadline(visible, timeoutMs, signal).finally(() =>
    document.removeEventListener('visibilitychange', done),
  );
}

function discardWidget(): void {
  if (widgetId !== undefined) {
    try {
      getWindowTurnstile()?.remove?.(widgetId);
    } catch {
      // Ignore cleanup errors.
    }
  }
  containerEl?.remove();
  containerEl = null;
  liveEl?.remove();
  liveEl = null;
  widgetId = undefined;
  renderedSiteKey = null;
}

/** Load the script ahead of the first request, so a photo is not left waiting for it. */
export function warmTurnstile(): void {
  if (!getTurnstileSiteKey() || isBrowserOffline() || typeof document === 'undefined') return;
  void startScriptLoad();
}

/**
 * Obtain a fresh single-use Turnstile token, or `null` when Turnstile is disabled,
 * offline, aborted, errored, or timed out (after 8 seconds).
 */
export async function getTurnstileToken(
  options: TurnstileTokenOptions = {},
): Promise<string | null> {
  const siteKey = options.siteKey?.trim() || getTurnstileSiteKey();
  if (!siteKey) return null;
  if (isBrowserOffline()) return null;
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (options.signal?.aborted) return null;

  const timeoutMs = options.timeoutMs ?? TURNSTILE_TIMEOUT_MS;

  const run = tokenQueue.then(async () => {
    if (options.signal?.aborted || isBrowserOffline()) return null;
    lastError = 'timeout';
    await waitUntilVisible(TURNSTILE_INTERACTIVE_MS, options.signal);
    if (options.signal?.aborted || isBrowserOffline()) return null;
    const first = await acquireFreshToken(siteKey, timeoutMs, options.signal);
    if (
      first.token ||
      first.interactiveTimedOut ||
      options.signal?.aborted ||
      isBrowserOffline()
    ) {
      return first.token;
    }
    // A phone back from the camera can fail the first try: start again with a new widget.
    discardWidget();
    const second = await acquireFreshToken(siteKey, timeoutMs, options.signal);
    return second.token;
  });
  tokenQueue = run.then(
    () => undefined,
    () => undefined,
  );

  const signal = options.signal;
  if (!signal) {
    return run;
  }
  return new Promise<string | null>((resolve, reject) => {
    const onAbort = (): void => resolve(null);
    if (signal.aborted) {
      resolve(null);
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    run.then(
      (token) => {
        signal.removeEventListener('abort', onAbort);
        resolve(token);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

/** Reset internal driver state between tests. */
export function _resetTurnstileForTesting(): void {
  finishActiveRun(null);
  setInteractiveActive(false);
  interactiveListeners.clear();
  const api = getWindowTurnstile();
  if (api && widgetId !== undefined) {
    try {
      api.remove?.(widgetId);
    } catch {
      // Ignore cleanup errors.
    }
  }
  if (containerEl && containerEl.parentNode) {
    containerEl.parentNode.removeChild(containerEl);
  }
  if (liveEl && liveEl.parentNode) {
    liveEl.parentNode.removeChild(liveEl);
  }
  scriptPromise = null;
  containerEl = null;
  liveEl = null;
  widgetId = undefined;
  renderedSiteKey = null;
  activeRun = null;
  tokenQueue = Promise.resolve();
}
