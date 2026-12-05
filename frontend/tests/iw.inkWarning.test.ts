import { afterEach, describe, expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { exploreAnnouncement, inkMismatch } from '../src/flow/navigation';
import { getLang, setLang, SUPPORTED_LANGS, t, tables, type Lang } from '../src/i18n';
import sineJson from '../public/samples/sine.json';

const sineScene = sineJson as unknown as DiagramScene;

type InkCheckScene = DiagramScene & { ink_check?: 'match' | 'mismatch' | null };

function withInkCheck(
  scene: DiagramScene,
  inkCheck: 'match' | 'mismatch' | null | undefined,
): InkCheckScene {
  if (inkCheck === undefined) {
    return { ...scene };
  }
  return { ...scene, ink_check: inkCheck };
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  return haystack.split(needle).length - 1;
}

describe('iw.inkWarning — exploreAnnouncement & i18n', () => {
  const initialLang = getLang();

  afterEach(() => {
    setLang(initialLang);
  });

  it('defines non-empty ink.mismatch in en, hi, and gu', () => {
    for (const lang of SUPPORTED_LANGS) {
      const value = tables[lang]['ink.mismatch'];
      expect(typeof value).toBe('string');
      expect(value?.trim().length).toBeGreaterThan(0);
    }
    expect(tables.en['ink.mismatch']).toBe('This curve may not match the page.');
    expect(tables.hi['ink.mismatch']).toBe('यह वक्र शायद पेज से मेल न खाए।');
    expect(tables.gu['ink.mismatch']).toBe('આ વક્ર કદાચ પાના સાથે મેળ ન ખાય.');
  });

  it('inkMismatch helper returns true only for ink_check === "mismatch"', () => {
    expect(inkMismatch(withInkCheck(sineScene, 'mismatch'))).toBe(true);
    expect(inkMismatch(withInkCheck(sineScene, 'match'))).toBe(false);
    expect(inkMismatch(withInkCheck(sineScene, null))).toBe(false);
    expect(inkMismatch(withInkCheck(sineScene, undefined))).toBe(false);
  });

  describe.each<Lang>(['en', 'hi', 'gu'])('language: %s', (lang) => {
    it('includes ink.mismatch exactly once after scene name and before backHint when mismatch + ai', () => {
      setLang(lang);
      const scene = withInkCheck(sineScene, 'mismatch');
      const text = exploreAnnouncement(scene, 'ai');
      const warn = t('ink.mismatch');
      const backHint = t('explore.backHint');
      const title = scene.title ?? '';

      expect(countOccurrences(text, warn)).toBe(1);
      const titleIdx = text.indexOf(title);
      const warnIdx = text.indexOf(warn);
      const backHintIdx = text.indexOf(backHint);
      expect(titleIdx).toBeGreaterThanOrEqual(0);
      expect(warnIdx).toBeGreaterThan(titleIdx);
      expect(warnIdx).toBeLessThan(backHintIdx);
    });

    it('emits neither warning nor verified/matches-the-page for match, null, or missing ink_check', () => {
      setLang(lang);
      const warn = t('ink.mismatch');
      for (const value of ['match', null, undefined] as const) {
        const text = exploreAnnouncement(withInkCheck(sineScene, value), 'ai');
        expect(text).not.toContain(warn);
        expect(text.toLowerCase()).not.toContain('verified');
        expect(text.toLowerCase()).not.toContain('matches the page');
      }
    });

    it('omits warning in raw and shared modes even when ink_check is mismatch', () => {
      setLang(lang);
      const warn = t('ink.mismatch');
      const scene = withInkCheck(sineScene, 'mismatch');

      expect(exploreAnnouncement(scene, 'raw')).not.toContain(warn);
      expect(exploreAnnouncement(scene, 'shared')).not.toContain(warn);
      expect(exploreAnnouncement(scene, 'ai', 'shared')).not.toContain(warn);
    });
  });
});
