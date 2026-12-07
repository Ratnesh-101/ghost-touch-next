/**
 * Offline bar-chart questions: which bar is biggest or smallest, the difference between two
 * named bars, and the total, in English, Hindi and Gujarati.
 *
 * Answers come from bar values only. A bar with no usable value is listed as missing and never
 * measured from its drawn height: heights come from a photo read by a vision model, so a number
 * taken from them would be invented. The student can still feel heights by tracing the bars.
 *
 * Pure core (tech.md rule 1): no DOM, React, browser API or i18n import. Total: junk input gives
 * a defined answer, never a throw. Spoken wording lives in flow/barQuery.ts.
 */

import type { DiagramScene } from './scene';
import { speakableName } from './speakable';

export type BarAsk = 'max' | 'min';

/** `question` is false for a bare phrase such as "tallest bar", which Guide keeps when on. */
export type BarQuery =
  | { readonly kind: 'extreme'; readonly ask: BarAsk; readonly question: boolean }
  | { readonly kind: 'total'; readonly question: boolean }
  | { readonly kind: 'diff'; readonly a: string; readonly b: string; readonly question: boolean };

/** A bar as it may be spoken: its label (or a speakable id), else null and its 1-based number. */
export interface NamedBar {
  readonly id: string;
  readonly name: string | null;
  readonly index: number;
}

export interface ValuedBar extends NamedBar {
  readonly value: number;
}

export type BarAnswer =
  | { readonly kind: 'noBars' }
  | { readonly kind: 'noValues'; readonly missing: readonly NamedBar[] }
  | {
      readonly kind: 'extreme';
      readonly ask: BarAsk;
      readonly value: number;
      readonly winners: readonly NamedBar[];
      readonly missing: readonly NamedBar[];
    }
  | { readonly kind: 'total'; readonly value: number; readonly counted: number; readonly missing: readonly NamedBar[] }
  | { readonly kind: 'diff'; readonly a: ValuedBar; readonly b: ValuedBar; readonly diff: number }
  | { readonly kind: 'unknownName'; readonly names: readonly string[]; readonly known: readonly NamedBar[] }
  | { readonly kind: 'missingValue'; readonly missing: readonly NamedBar[] };

function normalize(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()?।]/g, '')
    .replace(/\s+/g, ' ');
}

const MAX_EN = /\b(?:biggest|tallest|highest|largest|greatest|maximum|max|most)\b/;
const MIN_EN = /\b(?:smallest|shortest|lowest|least|minimum|min)\b/;
const QUESTION_EN = /\b(?:which|what|whats|what's)\b/;
const BAR_EN = /\b(?:bars?|columns?)\b/;

const MAX_HI_GU = [
  'सबसे बड़ा', 'सबसे बड़ी', 'सबसे ऊँचा', 'सबसे ऊंचा', 'सबसे ऊँची', 'सबसे ऊंची',
  'सबसे ज़्यादा', 'सबसे ज्यादा', 'सबसे अधिक', 'अधिकतम',
  'સૌથી મોટો', 'સૌથી મોટી', 'સૌથી મોટું', 'સૌથી ઊંચો', 'સૌથી ઊંચી', 'સૌથી ઊંચું',
  'સૌથી વધુ', 'મહત્તમ',
];
const MIN_HI_GU = [
  'सबसे छोटा', 'सबसे छोटी', 'सबसे नीचा', 'सबसे निचला', 'सबसे कम', 'न्यूनतम', 'सबसे लघु',
  'સૌથી નાનો', 'સૌથી નાની', 'સૌથી નાનું', 'સૌથી ટૂંકો', 'સૌથી ટૂંકી', 'સૌથી નીચો',
  'સૌથી ઓછો', 'સૌથી ઓછી', 'સૌથી ઓછું', 'લઘુત્તમ',
];
const QUESTION_HI_GU = ['कौन', 'किस', 'કયો', 'કયું', 'કઈ', 'કયા', 'કોણ', 'કોનું', 'કોની'];
const BAR_HI_GU = ['बार', 'स्तंभ', 'बार्स', 'બાર', 'સ્તંભ'];

const TOTAL_EN = /\b(?:total|sum|altogether|all together|add up|add them up)\b/;
const TOTAL_HI_GU = /(?:^|\s)(?:कुल|योग|जोड़|કુલ|સરવાળો)(?:\s|$)/;

/** "how many bars", "कितने", "કેટલા": a count, not a total; left to Ask. */
const COUNT_EN = /\b(?:how many|number of)\b/;
const COUNT_HI_GU = /(?:^|\s)(?:कितने|કેટલા)(?:\s|$)/;

const BARE_NUMBER = /^\d+(?:\.\d+)?$/;

const NAME_PREFIX = /^(?:the\s+)?(?:bar|column|बार|स्तंभ|બાર|સ્તંભ)\s+/;

function cleanName(s: string): string {
  return s.replace(NAME_PREFIX, '').trim();
}

const DIFF_PATTERNS: readonly RegExp[] = [
  /^(?:what is |whats |what's )?(?:the )?difference between (.+?) and (.+)$/,
  /^how much (?:more|bigger|taller|higher|greater|larger|less|smaller|shorter|lower) is (.+?) than (.+)$/,
  /^(?:what is |whats |what's )?(?:the )?(.+?) minus (.+)$/,
  // Hindi: "Q1 और Q4 में अंतर", "Q1 और Q4 के बीच क्या अंतर है"
  /^(.+?) और (.+?) (?:में|के बीच|का|की) (?:क्या )?(?:अंतर|अन्तर|फ़र्क|फर्क|फ़र्क़)(?: क्या)?(?: है)?$/,
  // Gujarati: "Q1 અને Q4 વચ્ચે તફાવત", "Q1 અને Q4 વચ્ચે શું તફાવત છે"
  /^(.+?) અને (.+?) (?:વચ્ચે|માં|નો|નું) (?:શું )?(?:તફાવત|ફરક)(?: શું)?(?: છે)?$/,
];

/** The bar question in a typed or spoken phrase, or null when it is not one. Never throws. */
export function matchBarQuery(input: string): BarQuery | null {
  if (typeof input !== 'string') return null;
  const norm = normalize(input);
  if (norm === '') return null;

  for (const re of DIFF_PATTERNS) {
    const m = norm.match(re);
    if (m && m[1] && m[2]) {
      const a = cleanName(m[1]);
      const b = cleanName(m[2]);
      // "50 minus 20" is arithmetic, not two bars.
      if (BARE_NUMBER.test(a) && BARE_NUMBER.test(b)) return null;
      if (a !== '' && b !== '') return { kind: 'diff', a, b, question: true };
    }
  }

  if (COUNT_EN.test(norm) || COUNT_HI_GU.test(norm)) return null;

  if (TOTAL_EN.test(norm) || TOTAL_HI_GU.test(norm)) {
    return { kind: 'total', question: true };
  }

  const isMax = MAX_EN.test(norm) || MAX_HI_GU.some((p) => norm.includes(p));
  const isMin = MIN_EN.test(norm) || MIN_HI_GU.some((p) => norm.includes(p));
  if (isMax === isMin) return null;
  const question = QUESTION_EN.test(norm) || QUESTION_HI_GU.some((p) => norm.includes(p));
  const mentionsBar = BAR_EN.test(norm) || BAR_HI_GU.some((p) => norm.includes(p));
  if (!question && !mentionsBar) return null;
  return { kind: 'extreme', ask: isMax ? 'max' : 'min', question };
}

/** Compare names the way people say them: case, spaces and punctuation ignored. */
function compact(s: string): string {
  return normalize(s).replace(/\s+/g, '');
}

/** Round off float noise (0.3 - 0.1) without hiding real decimals. */
function clean(n: number): number {
  return Number(n.toFixed(9));
}

interface Row {
  readonly named: NamedBar;
  readonly label: string;
  readonly value: number | null;
}

function rowsOf(scene: unknown): Row[] {
  if (scene === null || typeof scene !== 'object') return [];
  const bars = (scene as { bars?: unknown }).bars;
  if (!Array.isArray(bars)) return [];
  const rows: Row[] = [];
  bars.forEach((b: unknown, i: number) => {
    if (b === null || typeof b !== 'object') return;
    const r = b as { id?: unknown; label?: unknown; value?: unknown };
    const id = typeof r.id === 'string' ? r.id : String(i + 1);
    const label = typeof r.label === 'string' ? r.label : '';
    const value = typeof r.value === 'number' && Number.isFinite(r.value) ? r.value : null;
    rows.push({ named: { id, name: speakableName(label, id), index: i + 1 }, label, value });
  });
  return rows;
}

function findRow(rows: readonly Row[], name: string): Row | undefined {
  const q = compact(cleanName(normalize(name)));
  if (q === '') return undefined;
  return (
    rows.find((r) => compact(r.label) === q) ??
    rows.find((r) => compact(r.named.id) === q) ??
    rows.find((r) => r.named.name === null && String(r.named.index) === q)
  );
}

/**
 * Whether a difference question is meant for this chart's bars. True when both names are bars,
 * or when one is and the other is a single word that is not a number or a superlative
 * ("Mon and Fri": the student meant a bar, so hearing the real names helps more than Ask).
 * Otherwise ("the tallest and shortest bar", "Q1 minus 5") the question goes to Ask.
 */
export function diffMeansBars(scene: DiagramScene | null | undefined, q: BarQuery): boolean {
  if (q.kind !== 'diff') return true;
  const rows = rowsOf(scene);
  const ra = findRow(rows, q.a);
  const rb = findRow(rows, q.b);
  if (ra && rb) return true;
  if (!ra && !rb) return false;
  const other = cleanName(normalize(ra ? q.b : q.a));
  return /^\S+$/.test(other) && !BARE_NUMBER.test(other) && !MAX_EN.test(other) && !MIN_EN.test(other);
}

/** Answer a bar question from the scene's bar values only. Never throws. */
export function answerBarQuery(scene: DiagramScene | null | undefined, q: BarQuery): BarAnswer {
  const rows = rowsOf(scene);
  if (rows.length === 0) return { kind: 'noBars' };
  const missing = rows.filter((r) => r.value === null).map((r) => r.named);
  const valued = rows.filter((r): r is Row & { value: number } => r.value !== null);

  if (q.kind === 'diff') {
    const ra = findRow(rows, q.a);
    const rb = findRow(rows, q.b);
    if (!ra || !rb) {
      const names = [!ra ? q.a : null, !rb ? q.b : null].filter((n): n is string => n !== null);
      return { kind: 'unknownName', names, known: rows.map((r) => r.named) };
    }
    if (ra.value === null || rb.value === null) {
      const gone = [ra, rb].filter((r, k, all) => r.value === null && all.indexOf(r) === k);
      return { kind: 'missingValue', missing: gone.map((r) => r.named) };
    }
    return {
      kind: 'diff',
      a: { ...ra.named, value: ra.value },
      b: { ...rb.named, value: rb.value },
      diff: clean(Math.abs(ra.value - rb.value)),
    };
  }

  if (valued.length === 0) return { kind: 'noValues', missing };

  if (q.kind === 'total') {
    const sum = valued.reduce((s, r) => s + r.value, 0);
    return { kind: 'total', value: clean(sum), counted: valued.length, missing };
  }

  const values = valued.map((r) => r.value);
  const best = q.ask === 'max' ? Math.max(...values) : Math.min(...values);
  return {
    kind: 'extreme',
    ask: q.ask,
    value: best,
    winners: valued.filter((r) => r.value === best).map((r) => r.named),
    missing,
  };
}
