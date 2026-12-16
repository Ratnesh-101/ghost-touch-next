/**
 * Safe localStorage wrapper.
 *
 * Architecture rule: browser APIs live only in frontend/src/drivers/.
 * safeGet / safeSet / safeRemove wrap localStorage in try/catch and safely
 * no-op when localStorage is unavailable or in environments without window.
 */

export function safeGet(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch {
    // localStorage unavailable or restricted
  }
  return null;
}

export function safeSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // localStorage unavailable or restricted
  }
}

export function safeRemove(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // localStorage unavailable or restricted
  }
}

export const STORAGE_KEY_DIRECTIONS = 'gt_directions_enabled';
export const STORAGE_KEY_FINDING_SOUND = 'gt_finding_sound_enabled';
export const STORAGE_KEY_STICKY_LINE = 'gt_sticky_line_enabled';
export const STORAGE_KEY_CORNER_HEARTBEAT = 'gt_corner_heartbeat_enabled';
export const STORAGE_KEY_HIGH_CONTRAST = 'gt_high_contrast';
export const STORAGE_KEY_LARGE_PRINT = 'gt_large_print';
export const STORAGE_KEY_VOICE_PREFIX = 'gt_speech_voice_';

export type SettingsListener = (key?: string) => void;
const settingsListeners = new Set<SettingsListener>();

export function subscribeSettings(listener: SettingsListener): () => void {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

export function notifySettingsChanged(key?: string): void {
  for (const listener of settingsListeners) {
    try {
      listener(key);
    } catch {
      // safe no-op
    }
  }
}

let inMemoryDirectionsSetting: boolean | null = null;

function getStoredBoolean(inMemory: boolean | null, key: string, defaultValue: boolean): boolean {
  if (inMemory !== null) {
    return inMemory;
  }
  const stored = safeGet(key);
  if (stored === 'true') {
    return true;
  }
  if (stored === 'false') {
    return false;
  }
  return defaultValue;
}

export function getStoredDirectionsSetting(): boolean {
  return getStoredBoolean(inMemoryDirectionsSetting, STORAGE_KEY_DIRECTIONS, true);
}

export function setStoredDirectionsSetting(enabled: boolean): void {
  safeSet(STORAGE_KEY_DIRECTIONS, enabled ? 'true' : 'false');
  inMemoryDirectionsSetting = enabled;
  notifySettingsChanged(STORAGE_KEY_DIRECTIONS);
}

export function _resetDirectionsSettingForTesting(): void {
  inMemoryDirectionsSetting = null;
  safeRemove(STORAGE_KEY_DIRECTIONS);
  notifySettingsChanged(STORAGE_KEY_DIRECTIONS);
}

let inMemoryFindingSoundSetting: boolean | null = null;

export function getStoredFindingSoundSetting(): boolean {
  return getStoredBoolean(inMemoryFindingSoundSetting, STORAGE_KEY_FINDING_SOUND, true);
}

export function setStoredFindingSoundSetting(enabled: boolean): void {
  safeSet(STORAGE_KEY_FINDING_SOUND, enabled ? 'true' : 'false');
  inMemoryFindingSoundSetting = enabled;
  notifySettingsChanged(STORAGE_KEY_FINDING_SOUND);
}

export function _resetFindingSoundSettingForTesting(): void {
  inMemoryFindingSoundSetting = null;
  safeRemove(STORAGE_KEY_FINDING_SOUND);
  notifySettingsChanged(STORAGE_KEY_FINDING_SOUND);
}

let inMemoryStickyLineSetting: boolean | null = null;

export function getStoredStickyLineSetting(): boolean {
  return getStoredBoolean(inMemoryStickyLineSetting, STORAGE_KEY_STICKY_LINE, false);
}

export function setStoredStickyLineSetting(enabled: boolean): void {
  safeSet(STORAGE_KEY_STICKY_LINE, enabled ? 'true' : 'false');
  inMemoryStickyLineSetting = enabled;
  notifySettingsChanged(STORAGE_KEY_STICKY_LINE);
}

export function _resetStickyLineSettingForTesting(): void {
  inMemoryStickyLineSetting = null;
  safeRemove(STORAGE_KEY_STICKY_LINE);
  notifySettingsChanged(STORAGE_KEY_STICKY_LINE);
}

let inMemoryCornerHeartbeatSetting: boolean | null = null;

export function getStoredCornerHeartbeatSetting(): boolean {
  return getStoredBoolean(inMemoryCornerHeartbeatSetting, STORAGE_KEY_CORNER_HEARTBEAT, true);
}

export function setStoredCornerHeartbeatSetting(enabled: boolean): void {
  safeSet(STORAGE_KEY_CORNER_HEARTBEAT, enabled ? 'true' : 'false');
  inMemoryCornerHeartbeatSetting = enabled;
  notifySettingsChanged(STORAGE_KEY_CORNER_HEARTBEAT);
}

export function _resetCornerHeartbeatSettingForTesting(): void {
  inMemoryCornerHeartbeatSetting = null;
  safeRemove(STORAGE_KEY_CORNER_HEARTBEAT);
  notifySettingsChanged(STORAGE_KEY_CORNER_HEARTBEAT);
}

/** Normalize a language or BCP-47 tag (e.g. 'en-IN' -> 'en') for per-language voice storage. */
export function voiceStorageKey(lang: string): string {
  const trimmed = lang.trim().toLowerCase();
  const base = (trimmed.split(/[-_]/u)[0] ?? trimmed) || 'en';
  return `${STORAGE_KEY_VOICE_PREFIX}${base}`;
}

export function getStoredVoiceForLang(lang: string): string | null {
  const val = safeGet(voiceStorageKey(lang));
  if (val === null || val.trim() === '') return null;
  return val;
}

export function setStoredVoiceForLang(lang: string, voiceId: string | null): void {
  const key = voiceStorageKey(lang);
  if (voiceId === null || voiceId.trim() === '') {
    safeRemove(key);
  } else {
    safeSet(key, voiceId);
  }
  notifySettingsChanged(key);
}

let inMemoryHighContrastSetting: boolean | null = null;
let inMemoryLargePrintSetting: boolean | null = null;

/** Check OS `prefers-contrast: more` media query safely inside drivers/. */
export function prefersMoreContrast(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-contrast: more)').matches;
    }
  } catch {
    // matchMedia unavailable or restricted
  }
  return false;
}

/** Subscribe to OS `prefers-contrast: more` changes safely inside drivers/. */
export function subscribePrefersContrast(listener: () => void): () => void {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(prefers-contrast: more)');
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', listener);
        return () => mql.removeEventListener('change', listener);
      }
      if (typeof mql.addListener === 'function') {
        mql.addListener(listener);
        return () => mql.removeListener(listener);
      }
    }
  } catch {
    // matchMedia unavailable or restricted
  }
  return () => {};
}

export function getStoredHighContrastSetting(): boolean {
  if (inMemoryHighContrastSetting !== null) {
    return inMemoryHighContrastSetting;
  }
  const stored = safeGet(STORAGE_KEY_HIGH_CONTRAST);
  if (stored === 'true') {
    return true;
  }
  if (stored === 'false') {
    return false;
  }
  return prefersMoreContrast();
}

export function getStoredLargePrintSetting(): boolean {
  return getStoredBoolean(inMemoryLargePrintSetting, STORAGE_KEY_LARGE_PRINT, false);
}

/** Apply display option classes on the root <html> element. */
export function applyDisplaySettings(
  highContrast: boolean = getStoredHighContrastSetting(),
  largePrint: boolean = getStoredLargePrintSetting(),
): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.classList.toggle('gt-high-contrast', highContrast);
    document.documentElement.classList.toggle('gt-large-print', largePrint);
  }
}

export function setStoredHighContrastSetting(enabled: boolean): void {
  safeSet(STORAGE_KEY_HIGH_CONTRAST, enabled ? 'true' : 'false');
  inMemoryHighContrastSetting = enabled;
  applyDisplaySettings(enabled, getStoredLargePrintSetting());
  notifySettingsChanged(STORAGE_KEY_HIGH_CONTRAST);
}

export function _resetHighContrastSettingForTesting(): void {
  inMemoryHighContrastSetting = null;
  safeRemove(STORAGE_KEY_HIGH_CONTRAST);
  applyDisplaySettings();
  notifySettingsChanged(STORAGE_KEY_HIGH_CONTRAST);
}

export function setStoredLargePrintSetting(enabled: boolean): void {
  safeSet(STORAGE_KEY_LARGE_PRINT, enabled ? 'true' : 'false');
  inMemoryLargePrintSetting = enabled;
  applyDisplaySettings(getStoredHighContrastSetting(), enabled);
  notifySettingsChanged(STORAGE_KEY_LARGE_PRINT);
}

export function _resetLargePrintSettingForTesting(): void {
  inMemoryLargePrintSetting = null;
  safeRemove(STORAGE_KEY_LARGE_PRINT);
  applyDisplaySettings();
  notifySettingsChanged(STORAGE_KEY_LARGE_PRINT);
}
