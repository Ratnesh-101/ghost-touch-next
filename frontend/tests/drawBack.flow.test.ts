import { afterEach, describe, expect, it } from 'vitest';
import { parseExploreCommand } from '../src/flow/commands';
import { drawBackSpeech } from '../src/flow/drawBack';
import { setLang, tables } from '../src/i18n';
import type { DrawBackVerdict } from '../src/core/drawBack';

function placeholders(s: string): string[] {
  return [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
}

describe('Draw It Back flow & commands (DB-B)', () => {
  afterEach(() => {
    setLang('en');
  });

  it('parses draw_back phrases across en, hi and gu', () => {
    const phrases = [
      'draw it back',
      'Draw it back.',
      'draw back',
      'draw from memory',
      'वापस बनाओ',
      'याद से बनाओ',
      'પાછું દોરો',
      'યાદથી દોરો',
    ];
    for (const p of phrases) {
      expect(parseExploreCommand(p).type, p).toBe('draw_back');
    }
  });

  it('parses draw_done and draw_cancel only when isDrawActive is true', () => {
    expect(parseExploreCommand('done', { isDrawActive: true }).type).toBe('draw_done');
    expect(parseExploreCommand('हो गया', { isDrawActive: true }).type).toBe('draw_done');

    expect(parseExploreCommand('cancel', { isDrawActive: true }).type).toBe('draw_cancel');
    expect(parseExploreCommand('stop', { isDrawActive: true }).type).toBe('draw_cancel');
    expect(parseExploreCommand('रद्द करो', { isDrawActive: true }).type).toBe('draw_cancel');

    expect(parseExploreCommand('done').type).not.toBe('draw_done');
    expect(parseExploreCommand('stop').type).toBe('unknown');
    expect(parseExploreCommand('stop', { isGuideActive: true }).type).toBe('stop');
  });

  it('keeps existing questions and commands parsing as before', () => {
    expect(parseExploreCommand('how long is AB').type).toBe('unknown');
    expect(parseExploreCommand('where am I').type).toBe('where_am_i');
  });

  it('has every drawBack.* key in en, hi and gu with matching placeholders', () => {
    const drawKeys = Object.keys(tables.en).filter((k) => k.startsWith('drawBack.'));
    expect(drawKeys.length).toBeGreaterThan(0);

    for (const key of drawKeys) {
      const enVal = tables.en[key];
      const hiVal = tables.hi[key];
      const guVal = tables.gu[key];
      expect(enVal, `en missing ${key}`).toBeDefined();
      expect(hiVal, `hi missing ${key}`).toBeDefined();
      expect(guVal, `gu missing ${key}`).toBeDefined();
      expect(placeholders(hiVal!), `hi placeholders for ${key}`).toEqual(placeholders(enVal!));
      expect(placeholders(guVal!), `gu placeholders for ${key}`).toEqual(placeholders(enVal!));
    }
  });

  it('formats misplaced-corner verdict in en and hi without raw placeholders or English direction words', () => {
    const verdict: DrawBackVerdict = {
      status: 'graded',
      kind: 'polygon',
      expected: 3,
      got: 3,
      errors: [{ type: 'misplacedCorner', label: 'C', direction: 'left' }],
    };

    setLang('en');
    expect(drawBackSpeech(verdict)).toContain('Corner C should be further left.');

    setLang('hi');
    const hiSpeech = drawBackSpeech(verdict);
    expect(hiSpeech).not.toContain('{');
    expect(hiSpeech).not.toMatch(/\b(left|right|up|down)\b/i);
  });
});
