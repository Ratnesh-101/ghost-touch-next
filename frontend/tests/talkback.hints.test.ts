import { describe, expect, it } from 'vitest';

import { englishOnly, tables } from '../src/i18n';

type Lang = 'en' | 'hi' | 'gu';

const LANGS: readonly Lang[] = ['en', 'hi', 'gu'];

const KEYS: readonly string[] = [
  'host.explore.next',
  'host.raw.next',
  'help.touch',
  'explore.gestureHint',
  'spooky.capture.success',
  'spooky.sample.loaded',
  'spooky.capture.sampleLoaded',
  'revise.canvasLabel',
  'revise.touchHint',
  'revise.nothingFelt',
  'revise.feelAnswerHint',
  'bars.noValues',
];

/** Double-tap phrase that must appear in every hint string, per language. */
const DOUBLE_TAP_PHRASE: Record<Lang, string | RegExp> = {
  en: /double-tap/i,
  hi: 'डबल-टैप',
  gu: 'ડબલ-ટેપ',
};

/** One-finger phrase: if present, it must come after the double-tap phrase. */
const ONE_FINGER_PHRASE: Record<Lang, string | RegExp> = {
  en: /one finger/i,
  hi: 'एक उंगली',
  gu: 'એક આંગળી',
};

function indexOfPhrase(text: string, phrase: string | RegExp): number {
  return typeof phrase === 'string' ? text.indexOf(phrase) : text.search(phrase);
}

describe('TalkBack hint i18n tables', () => {
  it('exposes a table for every supported language', () => {
    for (const lang of LANGS) {
      expect(tables[lang]).toBeDefined();
      expect(typeof tables[lang]).toBe('object');
    }
  });

  for (const lang of LANGS) {
    describe(`language: ${lang}`, () => {
      it('defines a non-empty explore.gestureHintTalkBack string', () => {
        const value = tables[lang]['explore.gestureHintTalkBack'] as string | undefined;

        expect(value).toBeDefined();
        expect(value!.length).toBeGreaterThan(0);
      });

      for (const key of KEYS) {
        it(`defines a non-empty double-tap hint for "${key}"`, () => {
          const value = tables[lang][key] as string | undefined;

          // 1. Defined and non-empty.
          expect(value).toBeDefined();
          expect(value!.length).toBeGreaterThan(0);

          const text = value as string;

          // 2. Contains the double-tap phrase.
          const doubleTapIndex = indexOfPhrase(text, DOUBLE_TAP_PHRASE[lang]);
          expect(doubleTapIndex).toBeGreaterThanOrEqual(0);

          // 3. If the one-finger phrase is present, double-tap must come first.
          const oneFingerIndex = indexOfPhrase(text, ONE_FINGER_PHRASE[lang]);
          if (oneFingerIndex !== -1) {
            expect(doubleTapIndex).toBeLessThan(oneFingerIndex);
          }
        });
      }
    });
  }
});

describe('englishOnly TalkBack overrides', () => {
  const ENGLISH_ONLY_KEYS: readonly string[] = [
    'spooky.capture.success',
    'spooky.sample.loaded',
    'spooky.capture.sampleLoaded',
  ];

  for (const key of ENGLISH_ONLY_KEYS) {
    it(`returns a non-null, non-empty override for "${key}"`, () => {
      const value = englishOnly(key);

      expect(value).not.toBeNull();
      expect(value).toBeDefined();
      expect(typeof value).toBe('string');
      expect(value!.length).toBeGreaterThan(0);
      // TalkBack gesture first: this override is what is spoken in English.
      expect(value).toMatch(/double-tap and hold.*one finger/i);
    });
  }
});
