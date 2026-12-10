/**
 * Parser tests for Range Check voice/typed commands across English, Hindi, and Gujarati.
 *
 * Written test-first to verify:
 * - Valid two-sided and one-sided ranges parse in en, hi, gu (including decimals like 4.5).
 * - Clear range, out-of-range summary, and invalid range (lo >= hi or unclear) parse properly.
 * - Existing commands keep precedence over range phrases.
 * - Normal Ask questions are NEVER swallowed by range parsing.
 */
import { describe, expect, it } from 'vitest';
import barchartJson from '../public/samples/barchart.json';
import sineJson from '../public/samples/sine.json';
import triangleJson from '../public/samples/triangle.json';
import { makeInsetViewport } from '../src/core/geometry';
import type { DiagramScene } from '../src/core/scene';
import { executeExploreCommand, formatRangeSummarySpeech, parseExploreCommand } from '../src/flow/commands';
import { tables } from '../src/i18n';

const barchart = barchartJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;
const triangle = triangleJson as unknown as DiagramScene;
const barOpts = { hasBars: true, isGuideActive: false, scene: barchart };
const graphOpts = { hasBars: false, isGuideActive: false, scene: sine };
const geoOpts = { hasBars: false, isGuideActive: false, scene: triangle };

describe('Range Check command parser (en / hi / gu)', () => {
  it('parses English range setting phrases', () => {
    expect(parseExploreCommand('normal range 70 to 140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('normal is between 70 and 140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('70 to 140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('normal range 4.5 to 6.5', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 4.5, hi: 6.5 },
    });
    expect(parseExploreCommand('above 70', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: null },
    });
    expect(parseExploreCommand('below 140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: null, hi: 140 },
    });
  });

  it('parses Hindi range setting phrases', () => {
    expect(parseExploreCommand('सामान्य सीमा 70 से 140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('सामान्य 70 और 140 के बीच', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('70 से 140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('70 से ऊपर', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: null },
    });
    expect(parseExploreCommand('140 से नीचे', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: null, hi: 140 },
    });
    expect(parseExploreCommand('सामान्य सीमा 4.5 से 7.5', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 4.5, hi: 7.5 },
    });
  });

  it('parses Gujarati range setting phrases', () => {
    expect(parseExploreCommand('સામાન્ય શ્રેણી 70 થી 140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('સામાન્ય 70 અને 140 વચ્ચે', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('70 થી 140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('70 થી ઉપર', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: null },
    });
    expect(parseExploreCommand('140 થી નીચે', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: null, hi: 140 },
    });
    expect(parseExploreCommand('સામાન્ય શ્રેણી 4.5 થી 7.5', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 4.5, hi: 7.5 },
    });
  });

  it('parses clear range and out-of-range summary in en, hi, gu', () => {
    for (const phrase of ['clear range', 'सीमा हटाएं', 'सीमा हटाओ', 'શ્રેણી દૂર કરો', 'રેન્જ હટાવો']) {
      expect(parseExploreCommand(phrase, barOpts).type, phrase).toBe('range_clear');
    }
    for (const phrase of [
      'which are out of range',
      'which bars are out of range',
      'कौन से सीमा से बाहर हैं',
      'कौन से स्तंभ सीमा से बाहर हैं',
      'કયા શ્રેણીની બહાર છે',
      'કયા સ્તંભ શ્રેણીની બહાર છે',
    ]) {
      expect(parseExploreCommand(phrase, barOpts).type, phrase).toBe('range_summary');
    }
  });

  it('parses lo >= hi and digit-containing explicit range attempts as range_invalid', () => {
    for (const bad of [
      'normal range 140 to 70',
      'normal range 70 to 70',
      '140 to 70',
      '70 to 70',
      'normal range',
      'normal range 70 to',
      'normal range to 140',
      'normal range 70 to abc',
      'सामान्य सीमा 140 से 70',
      'सामान्य सीमा 70 से',
      'સામાન્ય શ્રેણી 140 થી 70',
      'સામાન્ય શ્રેણી 70 થી',
    ]) {
      expect(parseExploreCommand(bad, barOpts).type, bad).toBe('range_invalid');
    }
  });

  it('parses range phrases even without hasBars so non-bar scenes can speak the refusal line', () => {
    expect(parseExploreCommand('normal range 70 to 140').type).toBe('range_set');
    expect(parseExploreCommand('clear range').type).toBe('range_clear');
    expect(parseExploreCommand('which are out of range').type).toBe('range_summary');
  });

  it('keeps precedence for all existing commands', () => {
    expect(parseExploreCommand('normal speed', barOpts).type).toBe('set_rate');
    expect(parseExploreCommand('where am i', barOpts).type).toBe('where_am_i');
    expect(parseExploreCommand('repeat', barOpts).type).toBe('repeat');
    expect(parseExploreCommand('next corner', barOpts).type).toBe('next_corner');
    expect(parseExploreCommand('describe', barOpts).type).toBe('describe');
    expect(parseExploreCommand('help', barOpts).type).toBe('help');
    expect(parseExploreCommand('faster', barOpts).type).toBe('set_rate');
    expect(parseExploreCommand('slower', barOpts).type).toBe('set_rate');
    expect(parseExploreCommand('next peak', barOpts).type).toBe('landmark');
    expect(parseExploreCommand('which bar is biggest', barOpts).type).toBe('bar_query');
    expect(parseExploreCommand('difference between Q1 and Q4', barOpts).type).toBe('bar_query');
    expect(parseExploreCommand('total', barOpts).type).toBe('bar_query');
    expect(parseExploreCommand("what's left", barOpts).type).toBe('coverage');
    expect(parseExploreCommand('hear the shape', barOpts).type).toBe('sound_sketch');
    expect(parseExploreCommand('draw it back', barOpts).type).toBe('draw_back');
    expect(parseExploreCommand('walk me through', barOpts).type).toBe('walk_start');
    expect(parseExploreCommand('guide me to Q1', { ...barOpts, isGuideActive: true }).type).toBe('guide_to');
    expect(parseExploreCommand('stop', { ...barOpts, isGuideActive: true }).type).toBe('stop');
  });

  it('never swallows normal Ask questions across en, hi, gu', () => {
    for (const q of [
      'what is the normal range for glucose',
      'normal range for glucose',
      'what is the normal range here',
      'why is Tuesday above 140',
      'which bar is between 10 and 30',
      'how many bars are above 20',
      'what is above 70',
      'is Q1 in normal range',
      'explain the range of values',
      'सामान्य सीमा क्या है',
      'कौन सा स्तंभ 20 से ऊपर है',
      'સામાન્ય શ્રેણી શું છે',
      'કયો સ્તંભ 20 થી ઉપર છે',
      // Finding 3: ordinary Ask sentences containing "and/from/to/से/થી" without numeric range attempts
      'normal range of heart rate and blood pressure',
      'normal range for babies and adults',
      'normal range from the textbook',
      'normal range compared to Q1',
      'normal range for Q1 and Q2',
      'normal range between fasting and post meal',
      'normal range from morning to evening',
      'normal range seventy to eighty',
      'set range of age and height',
      'above the average and below the peak',
      'below the line from A to B',
      'सामान्य सीमा किताब से बताओ',
      'सामान्य सीमा कहाँ से देखें',
      'सामान्य सीमा पुरुष और महिला के लिए',
      'सामान्य सीमा बच्चों और बड़ों के लिए',
      'सामान्य सीमा सुबह से शाम तक',
      'सीमा और औसत में अंतर बताओ',
      'સામાન્ય શ્રેણી ચોપડી થી બતાવો',
      'સામાન્ય શ્રેણી પુરુષ અને સ્ત્રી માટે',
      'સામાન્ય શ્રેણી ક્યાંથી જોવી',
      'સામાન્ય શ્રેણી સવાર થી સાંજ સુધી',
      'શ્રેણી અને સરેરાશ વચ્ચે શું તફાવત છે',
    ]) {
      expect(parseExploreCommand(q, barOpts).type, q).toBe('unknown');
    }
  });

  it('parses Devanagari and Gujarati native digits across range forms', () => {
    expect(parseExploreCommand('सामान्य सीमा ७० से १४०', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('७० से १४०', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('७० से ऊपर', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: null },
    });
    expect(parseExploreCommand('સામાન્ય શ્રેણી ૭૦ થી ૧૪૦', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('૭૦ થી ૧૪૦', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('૭૦ થી ઉપર', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: null },
    });
    expect(parseExploreCommand('सामान्य सीमा १४० से ७०', barOpts).type).toBe('range_invalid');
  });

  it('Finding 12: does not intercept bare interval/comparison phrases on graphs or geometry, while keeping explicit range refusals', () => {
    for (const opts of [graphOpts, geoOpts]) {
      for (const bare of [
        'above 0',
        'below 10',
        'between 0 and 1',
        '70 to 140',
        '70-140',
        '70 से 140',
        '70 से ऊपर',
        '70 થી 140',
        '70 થી ઉપર',
      ]) {
        expect(parseExploreCommand(bare, opts).type, bare).toBe('unknown');
      }
      expect(parseExploreCommand('normal range 70 to 140', opts).type).toBe('range_set');
      expect(parseExploreCommand('clear range', opts).type).toBe('range_clear');
      expect(parseExploreCommand('which are out of range', opts).type).toBe('range_summary');
      expect(parseExploreCommand('normal range 140 to 70', opts).type).toBe('range_invalid');
    }
  });

  it('Findings 4-8: supports negative hyphens, hi/gu hyphens, "to above/below", punctuation, and singular/in-range summaries', () => {
    expect(parseExploreCommand('-10-10', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: -10, hi: 10 },
    });
    expect(parseExploreCommand('normal range -10 - 10', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: -10, hi: 10 },
    });
    expect(parseExploreCommand('सामान्य सीमा 70-140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('સામાન્ય શ્રેણી 70-140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('set normal range to above 70', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: null },
    });
    expect(parseExploreCommand('set range to below 140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: null, hi: 140 },
    });
    expect(parseExploreCommand('normal range: 70 to 140', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('normal range, 70 to 140,', barOpts)).toMatchObject({
      type: 'range_set',
      normalRange: { lo: 70, hi: 140 },
    });
    expect(parseExploreCommand('which bar is out of range', barOpts).type).toBe('range_summary');
    expect(parseExploreCommand('which bar is in range', barOpts).type).toBe('range_summary');
    expect(parseExploreCommand('कौन से सीमा में हैं', barOpts).type).toBe('range_summary');
    expect(parseExploreCommand('કયા શ્રેણીમાં છે', barOpts).type).toBe('range_summary');
  });

  it('Finding 15: speaks small out-of-range deltas without rounding down to 0', () => {
    const tinyScene: DiagramScene = {
      version: 1,
      kind: 'bar_chart',
      title: 'A1C',
      bars: [{ id: 'q1', label: 'Q1', value: 6.504, x0: 0.1, x1: 0.2, y_top: 0.3, y_base: 0.9 }],
    };
    const speech = formatRangeSummarySpeech(tinyScene, { lo: 4.5, hi: 6.5 });
    expect(speech).toContain('by 0.004');
    expect(speech).not.toMatch(/by 0(?:\.(?!\d)|\s|$)/);
  });

  it('Finding 16: empty bar_chart (bars: []) speaks bars.none uniformly across range commands', () => {
    const emptyBar: DiagramScene = { ...barchart, bars: [] };
    const ctx = {
      scene: emptyBar,
      view: makeInsetViewport(400, 400),
      cursorNorm: null,
      lastSpoken: '',
      currentCornerIndex: -1,
      currentRate: 'normal' as const,
      isRaw: false,
      normalRange: null,
    };
    for (const cmd of [
      { type: 'range_set' as const, normalRange: { lo: 70, hi: 140 }, raw: 'normal range 70 to 140' },
      { type: 'range_summary' as const, raw: 'which are out of range' },
      { type: 'range_invalid' as const, raw: 'normal range 140 to 70' },
      { type: 'range_clear' as const, raw: 'clear range' },
    ]) {
      expect(executeExploreCommand(cmd, ctx).speech, cmd.type).toBe(tables.en['bars.none']);
    }
  });
});
