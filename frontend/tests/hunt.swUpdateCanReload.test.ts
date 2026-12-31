// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createUpdateWatcher, RELOADED_STORAGE_KEY, type StorageLike } from '../src/drivers/swUpdate';

function memoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

describe('hunt: swUpdate canReload', () => {
  it('is true before any reload in this session', () => {
    const watcher = createUpdateWatcher({ sw: null, storage: memoryStorage(), reload: vi.fn() });
    expect(watcher.canReload?.()).toBe(true);
  });

  it('is false once this session has already reloaded, so no "reloading" speech is promised', () => {
    const reload = vi.fn();
    const watcher = createUpdateWatcher({ sw: null, storage: memoryStorage(), reload });
    expect(watcher.reloadOnce('sw-update')).toBe(true);
    expect(watcher.canReload?.()).toBe(false);
    expect(watcher.reloadOnce('sw-update')).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('is false when sessionStorage already records a reload', () => {
    const watcher = createUpdateWatcher({
      sw: null,
      storage: memoryStorage({ [RELOADED_STORAGE_KEY]: 'sw-update' }),
      reload: vi.fn(),
    });
    expect(watcher.canReload?.()).toBe(false);
  });
});
