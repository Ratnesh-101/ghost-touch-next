/**
 * Parser & command execution tests for Read table across English, Hindi, and Gujarati.
 *
 * Verifies:
 * - "read table", "read the values", "read all values" (and hi/gu equivalents) parse to 'read_table'.
 * - Existing commands keep precedence.
 * - Normal Ask questions containing "read" or "values" are NEVER swallowed.
 * - Executing 'read_table' and 'help' commands produces expected offline speech.
 */
import { afterEach, describe, expect, it } from 'vitest';
import barchartJson from '../public/samples/barchart.json';
import sineJson from '../public/samples/sine.json';
import triangleJson from '../public/samples/triangle.json';
import { makeInsetViewport } from '../src/core/geometry';
import type { DiagramScene } from '../src/core/scene';
import { executeExploreCommand, parseExploreCommand } from '../src/flow/commands';
import { setLang, tables } from '../src/i18n';

const barchart = barchartJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;
const triangle = triangleJson as unknown as DiagramScene;

const makeCtx = (scene: DiagramScene, isRaw = false) => ({
  scene,
  view: makeInsetViewport(400, 400),
  cursorNorm: null,
  lastSpoken: '',
  currentCornerIndex: -1,
  currentRate: 'normal' as const,
  isRaw,
});

afterEach(() => {
  setLang('en');
});

describe('Read table command parser (en / hi / gu)', () => {
  it('parses Read table phrases in English, Hindi, and Gujarati', () => {
    for (const phrase of [
      'read table',
      'Read table.',
      'read the table',
      'read the values',
      'read all values',
      'Read all the values?',
      'तालिका पढ़ें',
      'तालिका पढ़ो',
      'सभी मान पढ़ें',
      'सारे मान पढ़ो',
      'કોષ્ટક વાંચો',
      'બધા મૂલ્યો વાંચો',
      'બધાં મૂલ્યો વાંચો',
    ]) {
      expect(parseExploreCommand(phrase, { hasBars: true, scene: barchart }).type, phrase).toBe('read_table');
      expect(parseExploreCommand(phrase, { hasBars: false, scene: sine }).type, phrase).toBe('read_table');
      expect(parseExploreCommand(phrase, { isGuideActive: true, scene: barchart }).type, phrase).toBe('read_table');
    }
  });

  it('never swallows Ask questions containing read / table / values', () => {
    for (const q of [
      'how do I read this table',
      'why are the values increasing',
      'what are the values of Q1 and Q2',
      'can you read the values above 20',
      'please read all values that are negative',
      'read me the labels again please',
      'explain what the table shows',
      'क्या आप तालिका के मान समझा सकते हैं',
      'શું તમે કોષ્ટકના મૂલ્યો સમજાવી શકો',
    ]) {
      expect(parseExploreCommand(q, { hasBars: true, scene: barchart }).type, q).toBe('unknown');
    }
  });

  it('keeps precedence for existing commands', () => {
    expect(parseExploreCommand('read scene').type).toBe('describe');
    expect(parseExploreCommand('describe').type).toBe('describe');
    expect(parseExploreCommand('help').type).toBe('help');
    expect(parseExploreCommand('which bar is biggest', { hasBars: true, scene: barchart }).type).toBe('bar_query');
    expect(parseExploreCommand('normal range 70 to 140', { hasBars: true, scene: barchart }).type).toBe('range_set');
  });

  it('executes read_table for bar chart, graph, and unavailable scenes', () => {
    const barRes = executeExploreCommand(parseExploreCommand('read table'), makeCtx(barchart));
    expect(barRes.speech).toBe(
      'Bar 1 of 4: Q1, 10. Bar 2 of 4: Q2, 25. Bar 3 of 4: Q3, 18. Bar 4 of 4: Q4, 32. Total 4 bars.',
    );

    const graphRes = executeExploreCommand(parseExploreCommand('read all values'), makeCtx(sine));
    expect(graphRes.speech).toContain('1 of 5: x-axis crossing, left.');
    expect(graphRes.speech).toContain('Total 5 landmarks.');

    for (const [scene, raw] of [
      [triangle, false],
      [barchart, true],
      [{ ...barchart, kind: 'unknown' } as DiagramScene, false],
    ] as const) {
      const res = executeExploreCommand(parseExploreCommand('read table'), makeCtx(scene, raw));
      expect(res.speech).toBe(tables.en['readTable.unavailable']);
    }
  });

  it('includes help.readTable in the help command for eligible bar charts and graphs, not geometry or raw', () => {
    const barHelp = executeExploreCommand(parseExploreCommand('help'), makeCtx(barchart)).speech;
    expect(barHelp).toContain(tables.en['commands.help']);
    expect(barHelp).toContain(tables.en['help.readTable']);

    const graphHelp = executeExploreCommand(parseExploreCommand('help'), makeCtx(sine)).speech;
    expect(graphHelp).toContain(tables.en['commands.helpGraph']);
    expect(graphHelp).toContain(tables.en['help.readTable']);

    const triHelp = executeExploreCommand(parseExploreCommand('help'), makeCtx(triangle)).speech;
    expect(triHelp).toBe(tables.en['commands.help']);

    const rawHelp = executeExploreCommand(parseExploreCommand('help'), makeCtx(barchart, true)).speech;
    expect(rawHelp).not.toContain(tables.en['help.readTable']);
  });
});
