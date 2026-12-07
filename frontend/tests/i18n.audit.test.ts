/**
 * Fixes from docs/stem/I18N_AUDIT.md (defects 1-7 and 9). Defect 8 is left as is (see the audit).
 * All hi / gu text stays machine translated; these tests check wording rules, not quality.
 */
// @ts-expect-error Node runtime fs in Vitest node environment
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseExploreCommand } from '../src/flow/commands';
import { matchLandmarkCommand } from '../src/guide/semantic';
import { tables } from '../src/i18n';

const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();

describe('defect 7: the spoken words for an x-axis crossing are accepted as commands', () => {
  const table: ReadonlyArray<readonly [string, 'next' | 'previous' | 'count']> = [
    ['अगला कटान', 'next'],
    ['अगले कटान', 'next'],
    ['अगला x-अक्ष कटान', 'next'],
    ['पिछला कटान', 'previous'],
    ['पिछला x-अक्ष कटान', 'previous'],
    ['कितने कटान', 'count'],
    ['कितने कटान हैं', 'count'],
    ['कटान कितने हैं', 'count'],
    ['આગલું છેદન', 'next'],
    ['આગળનું છેદન', 'next'],
    ['આગલું x-અક્ષ છેદન', 'next'],
    ['પાછલું છેદન', 'previous'],
    ['પાછલું x-અક્ષ છેદન', 'previous'],
    ['કેટલા છેદન', 'count'],
    ['કેટલા છેદન છે', 'count'],
    ['છેદન કેટલા છે', 'count'],
  ];

  it('the app speaks the same word the commands accept', () => {
    expect(tables.hi['landmark.kind.zero']).toContain('कटान');
    expect(tables.gu['landmark.kind.zero']).toContain('છેદન');
  });

  it('each phrase is a zero landmark command, Guide on or off', () => {
    const wrong = table.flatMap(([text, action]) => {
      const m = matchLandmarkCommand(text);
      const off = parseExploreCommand(text);
      const on = parseExploreCommand(text, { isGuideActive: true });
      const ok =
        m?.action === action &&
        m.kind === 'zero' &&
        [off, on].every((p) => p.type === 'landmark' && p.landmark?.action === action && p.landmark.kind === 'zero');
      return ok ? [] : [`"${text}" -> ${JSON.stringify(m)} / ${off.type} / ${on.type}`];
    });
    expect(wrong).toEqual([]);
  });

  it('questions that only contain the word still go to Ask', () => {
    for (const q of [
      'कटान का मतलब क्या है',
      'वक्र x-अक्ष को कहाँ काटता है',
      'क्या अगला कटान शिखर से पहले है',
      'છેદન એટલે શું',
      'વક્ર x-અક્ષને ક્યાં છેદે છે',
      'શું આગલું છેદન શિખર પહેલાં છે',
    ]) {
      expect(matchLandmarkCommand(q), q).toBeNull();
      expect(parseExploreCommand(q).type, q).not.toBe('landmark');
    }
  });
});

describe('defects 2 and 3: "bar" words that also mean "twelve" / "times" are not used for a count of bars', () => {
  it('gu uses સ્તંભ, not બાર, in the bar answers and bar Help', () => {
    for (const k of ['bars.unnamed', 'bars.total', 'bars.totalPartial', 'help.bars']) {
      expect(tables.gu[k], k).not.toContain('બાર');
      expect(tables.gu[k], k).toContain('સ્તંભ');
    }
  });
  it('hi uses स्तंभ for a number of bars and for an unnamed bar', () => {
    expect(tables.hi['bars.total']).toContain('{n} स्तंभों से');
    expect(tables.hi['bars.totalPartial']).toContain('{n} स्तंभों');
    expect(tables.hi['bars.unnamed']).toBe('स्तंभ {n}');
    for (const k of ['bars.total', 'bars.totalPartial', 'bars.unnamed']) expect(tables.hi[k], k).not.toContain('बार');
    expect(tables.hi['help.bars']).not.toContain('दो बार');
  });
});

describe('defect 4: drawBack.empty names the real Cancel button', () => {
  for (const lang of ['hi', 'gu'] as const) {
    it(lang, () => {
      const s = tables[lang]['drawBack.empty'] ?? '';
      expect(s).not.toMatch(/Cancel/);
      expect(s).toContain(tables[lang]['drawBack.cancel']);
    });
  }
});

describe('defect 5: drawBack.start names the screen reader and Back as the rest of the app does', () => {
  const words = { hi: ['स्क्रीन रीडर', 'बैक'], gu: ['સ્ક્રીન રીડર', 'બેક'] } as const;
  for (const lang of ['hi', 'gu'] as const) {
    it(lang, () => {
      const s = tables[lang]['drawBack.start'] ?? '';
      const [reader, back] = words[lang];
      expect(tables[lang]['help.touch']).toContain(reader);
      expect(s).toContain(reader);
      expect(s).toContain(back);
      expect(s).not.toMatch(/\bBack\b/);
    });
  }
});

describe('defect 6: drawBack.misplaced in hi reads "a little further"', () => {
  it('hi', () => {
    expect(tables.hi['drawBack.misplaced']).toContain('थोड़ा और {dir}');
    expect(tables.hi['drawBack.misplacedUnnamed']).toContain('थोड़ा और {dir}');
  });
});

describe('defect 9: the biggest / smallest bar does not end in a word-for-word "at"', () => {
  it('hi and gu', () => {
    for (const k of ['bars.max.one', 'bars.min.one']) {
      expect(tables.hi[k], k).not.toContain('{value} पर');
      expect(tables.gu[k], k).not.toContain('{value} પર');
      expect(tables.hi[k], k).toMatch(/^\{name\} .+: \{value\}।$/);
      expect(tables.gu[k], k).toMatch(/^\{name\} .+: \{value\}\.$/);
    }
  });
});

describe('placeholders stay identical in every language', () => {
  it('every key', () => {
    const bad = Object.keys(tables.en).filter(
      (k) =>
        JSON.stringify(placeholders(tables.en[k] ?? '')) !== JSON.stringify(placeholders(tables.hi[k] ?? '')) ||
        JSON.stringify(placeholders(tables.en[k] ?? '')) !== JSON.stringify(placeholders(tables.gu[k] ?? '')),
    );
    expect(bad).toEqual([]);
  });
});

describe('defect 1: the 42 keys are listed for native review, marked machine translated', () => {
  const keys = [
    'ask.closeBox', 'ask.errorTimeout.typed', 'ask.errorBusy.typed', 'ask.errorServer.typed',
    'ask.errorBadResponse.typed', 'ask.errorServerUnreachable.typed', 'capture.photoLost', 'explore.readAll',
    'explore.readAllTitle', 'explore.readAllClose', 'overview.geometry.lengths', 'compass.sideLength',
    'drawBack.phrases', 'drawBack.donePhrases', 'drawBack.cancelPhrases', 'drawBack.done', 'drawBack.cancel',
    'drawBack.cancelled', 'drawBack.restored', 'drawBack.empty', 'drawBack.unsure', 'drawBack.unsupported',
    'drawBack.refuseInk', 'drawBack.cornersMatch', 'drawBack.peaksMatch', 'drawBack.cornerCount',
    'drawBack.peakCount', 'drawBack.misplaced', 'drawBack.misplacedUnnamed', 'drawBack.noBigErrors',
    'drawBack.dir.up', 'drawBack.dir.down', 'drawBack.dir.left', 'drawBack.dir.right', 'camera.title',
    'camera.open', 'camera.take', 'camera.cancel', 'camera.notReady', 'camera.denied', 'camera.failed',
    'ink.mismatch',
  ];
  const read = (name: string): string[] =>
    (fs.readFileSync(new URL(`../../docs/user-test/${name}`, import.meta.url), 'utf-8') as string).split('\n');
  const csv = read('translation-review.csv');
  const md = read('translation-review.md');

  it('42 distinct keys', () => expect(new Set(keys).size).toBe(42));

  it('csv: one row each, current hi / gu text, empty OK? columns, machine-translated note', () => {
    const wrong = keys.filter((k) => {
      const rows = csv.filter((l) => l.startsWith(`"${k}"`) || l.startsWith(`"${k} (spoken)"`));
      if (rows.length !== 1) return true;
      const cells = JSON.parse(`[${rows[0]}]`) as string[];
      return !(
        cells.length === 8 &&
        cells[1] === tables.en[k] &&
        cells[2] === tables.hi[k] &&
        cells[3] === tables.gu[k] &&
        cells[4] === '' &&
        cells[5] === '' &&
        /machine-translated, needs native review/.test(cells[7] ?? '')
      );
    });
    expect(wrong).toEqual([]);
  });

  it('md: one row each, machine-translated note', () => {
    const wrong = keys.filter((k) => {
      const rows = md.filter((l) => l.startsWith(`| \`${k}\``) || l.startsWith(`| \`${k} (spoken)\``));
      return rows.length !== 1 || !/machine-translated, needs native review/.test(rows[0] ?? '');
    });
    expect(wrong).toEqual([]);
  });
});
