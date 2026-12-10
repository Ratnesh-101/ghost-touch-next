/**
 * Pure "Range Check" logic for bar-chart health/biology readings (glucose, blood pressure,
 * heart rate, growth charts).
 *
 * Pure core (tech.md rule 1): no DOM, React, browser API, or i18n import.
 * Total: arbitrary junk input never throws. Uses `core/speakable.ts` so internal ids
 * are never exposed as speakable bar names.
 */

import type { DiagramScene } from './scene';
import { speakableName } from './speakable';

/**
 * Normal range with inclusive bounds.
 * At least one of `lo` / `hi` is a finite number; when both are present, `lo < hi`.
 */
export interface NormalRange {
  readonly lo: number | null;
  readonly hi: number | null;
}

export type RangeStatus = 'in' | 'above' | 'below' | 'unknown';

export type RangeCommand =
  | { readonly kind: 'set'; readonly range: NormalRange }
  | { readonly kind: 'clear' }
  | { readonly kind: 'summary' }
  | { readonly kind: 'invalid' };

export interface ClassifiedBar {
  readonly id: string;
  readonly name: string | null;
  readonly index: number;
  readonly value: number | null;
  readonly status: RangeStatus;
  /** Positive distance outside the range when status is 'above' or 'below'; null otherwise. */
  readonly by: number | null;
}

export type RangeSummary =
  | { readonly available: false; readonly reason: 'notBarChart' | 'raw' }
  | {
      readonly available: true;
      readonly total: number;
      readonly inCount: number;
      readonly aboveCount: number;
      readonly belowCount: number;
      readonly unknownCount: number;
      readonly items: readonly ClassifiedBar[];
      readonly outOfRange: readonly ClassifiedBar[];
      readonly noValue: readonly ClassifiedBar[];
    };

/** Short machine-style ids (b1, bar1, bar-1, bar_a) are never spoken as names, matching core/coverage.ts. */
const MACHINE_SHORT_ID = /^(?:[a-z]{1,5}[_-]?\d+|(?:bar|col|item|row|raw|pt|seg)[_-][a-z0-9]+)$/i;

function barSpeakableName(label: string | undefined, id: string): string | null {
  if (typeof label === 'string') {
    const l = label.trim();
    if (l !== '') return l;
  }
  if (typeof id !== 'string') return null;
  const i = id.trim();
  if (i === '' || MACHINE_SHORT_ID.test(i)) return null;
  return speakableName(label, i);
}

function cleanFloat(n: number): number {
  const rounded = Number(n.toFixed(9));
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Format a numeric reading or delta for speech: at most 2 decimals, preserving tiny non-zero deltas. */
export function formatRangeDelta(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 0.01) {
    const rounded = Number(n.toFixed(2));
    return String(Object.is(rounded, -0) ? 0 : rounded);
  }
  const decimals = Math.min(9, Math.max(3, Math.ceil(-Math.log10(abs)) + 1));
  return n.toFixed(decimals).replace(/\.?0+$/, '');
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseNumToken(token: string | undefined): number | null {
  if (typeof token !== 'string' || token.trim() === '') return null;
  const n = Number(token.trim());
  if (!Number.isFinite(n)) return null;
  return Object.is(n, -0) ? 0 : n;
}

/** True when `range` has at least one finite bound and satisfies `lo < hi` when two-sided. */
export function isValidRange(range: unknown): range is NormalRange {
  if (range === null || typeof range !== 'object') return false;
  const r = range as { lo?: unknown; hi?: unknown };
  const loOk = r.lo === null || isFiniteNum(r.lo);
  const hiOk = r.hi === null || isFiniteNum(r.hi);
  if (!loOk || !hiOk) return false;
  if (r.lo === null && r.hi === null) return false;
  if (isFiniteNum(r.lo) && isFiniteNum(r.hi)) {
    return r.lo < r.hi;
  }
  return true;
}

function normalizeDigits(input: string): string {
  return input
    .replace(/[\u0966-\u096F]/g, (ch) => String(ch.charCodeAt(0) - 0x0966))
    .replace(/[\u0AE6-\u0AEF]/g, (ch) => String(ch.charCodeAt(0) - 0x0AE6));
}

function normalizePhrase(input: string): string {
  return normalizeDigits(input)
    .toLowerCase()
    .trim()
    .replace(/(\D)[:,;]+/g, '$1 ')
    .replace(/[:,;]+(\D)/g, ' $1')
    .replace(/[.?!।॥,:;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const CLEAR_PATTERNS: readonly RegExp[] = [
  /^(?:clear|reset|remove|turn off)\s+(?:the\s+)?(?:normal\s+)?range$/,
  /^stop\s+range(?:\s+check)?$/,
  /^(?:सामान्य\s+)?(?:सीमा|रेंज)\s+(?:हटाएं|हटाओ|साफ करें|साफ करो|रीसेट करें|रीसेट करो|बंद करें|बंद करो)$/,
  /^(?:સામાન્ય\s+)?(?:શ્રેણી|રેન્જ)\s+(?:દૂર કરો|હટાવો|હટાવી દો|સાફ કરો|રીસેટ કરો|બંધ કરો)$/,
];

const SUMMARY_PATTERNS: readonly RegExp[] = [
  /^which(?:\s+bars?)?\s+(?:is|are)\s+(?:out\s+of|in)\s+range$/,
  /^(?:what(?:'s|s|\s+is)|whats)\s+(?:out\s+of|in)\s+range$/,
  /^(?:out\s+of\s+range|range\s+summary|check\s+range|range\s+check)$/,
  /^(?:कौन\s+से|कौन\s+सी|कौन\s+सा|कौन)(?:\s+(?:स्तंभ|बार))?\s+(?:(?:सीमा|रेंज)\s+(?:से\s+)?)?बाहर\s+(?:हैं|है)$/,
  /^(?:कौन\s+से|कौन\s+सी|कौन\s+सा|कौन)(?:\s+(?:स्तंभ|बार))?\s+(?:सीमा|रेंज)\s+में\s+(?:हैं|है)$/,
  /^(?:सीमा|रेंज)\s+से\s+बाहर$/,
  /^(?:सीमा|रेंज)\s+(?:जांच|सारांश)$/,
  /^(?:કયા|કઈ|કયું|કયો)(?:\s+(?:સ્તંભ|બાર))?\s+(?:(?:શ્રેણી|રેન્જ)(?:ની)?\s+)?બહાર\s+છે$/,
  /^(?:કયા|કઈ|કયું|કયો)(?:\s+(?:સ્તંભ|બાર))?\s+(?:શ્રેણી|રેન્જ)\s*માં\s+છે$/,
  /^(?:શ્રેણી|રેન્જ)(?:ની)?\s+બહાર$/,
  /^(?:શ્રેણી|રેન્જ)\s+(?:તપાસો|સારાંશ)$/,
];

const QUESTION_START =
  /^(?:is|are|do|does|did|can|could|would|will|tell me|explain)(?:\s|$)/;
const QUESTION_WH =
  /(?:^|\s)(?:what|whats|what's|which|why|how|when|where|who|क्या|कौन|क्यों|कैसे|कितने|किस|कहाँ|कहां|कब|किधर|કયો|કઈ|કયું|કયા|કોણ|શું|કેમ|કેવી|કેટલા|ક્યાં|ક્યારે|કોનું|કોની|કોના)(?:\s|$)/;

const TWO_SIDED_PATTERNS: readonly RegExp[] = [
  // English with prefix
  /^(?:(?:set|check)\s+)?(?:(?:the\s+)?normal\s+range|normal(?:\s+is)?|(?:the\s+)?range(?:\s+is)?)\s+(?:is\s+|to\s+)?(?:between\s+|from\s+)?(-?\d+(?:\.\d+)?)\s+(?:to|and|through|till|until)\s+(-?\d+(?:\.\d+)?)$/,
  /^(?:(?:set|check)\s+)?(?:(?:the\s+)?normal\s+range|normal(?:\s+is)?|(?:the\s+)?range(?:\s+is)?)\s+(?:is\s+|to\s+)?(-?\d+(?:\.\d+)?)\s*[-–—]\s*(-?\d+(?:\.\d+)?)$/,
  /^(?:between|from)\s+(-?\d+(?:\.\d+)?)\s+(?:to|and)\s+(-?\d+(?:\.\d+)?)$/,
  // Bare ASR / numeric pairs
  /^(-?\d+(?:\.\d+)?)\s+(?:to|through|till|until)\s+(-?\d+(?:\.\d+)?)$/,
  /^(-?\d+(?:\.\d+)?)\s*[-–—]\s*(-?\d+(?:\.\d+)?)$/,
  // Hindi
  /^(?:(?:सामान्य|नॉर्मल)\s+(?:सीमा|रेंज)|(?:सामान्य|नॉर्मल)|(?:सीमा|रेंज))\s+(-?\d+(?:\.\d+)?)\s+(?:से|to)\s+(-?\d+(?:\.\d+)?)(?:\s+तक)?(?:\s+(?:है|रखें|सेट करें|सेट करो|करें|करो))?$/,
  /^(?:(?:सामान्य|नॉर्मल)\s+(?:सीमा|रेंज)|(?:सामान्य|नॉर्मल)|(?:सीमा|रेंज))\s+(-?\d+(?:\.\d+)?)\s*[-–—]\s*(-?\d+(?:\.\d+)?)(?:\s+(?:है|रखें|सेट करें|सेट करो|करें|करो))?$/,
  /^(?:(?:सामान्य|नॉर्मल)\s+(?:सीमा|रेंज)|(?:सामान्य|नॉर्मल)|(?:सीमा|रेंज))\s+(-?\d+(?:\.\d+)?)\s+और\s+(-?\d+(?:\.\d+)?)\s+के\s+बीच(?:\s+(?:है|रखें|सेट करें|सेट करो|करें|करो))?$/,
  /^(-?\d+(?:\.\d+)?)\s+से\s+(-?\d+(?:\.\d+)?)(?:\s+तक)?(?:\s+(?:है|रखें|सेट करें|सेट करो|करें|करो))?$/,
  /^(-?\d+(?:\.\d+)?)\s+और\s+(-?\d+(?:\.\d+)?)\s+के\s+बीच(?:\s+(?:है|रखें|सेट करें|सेट करो|करें|करो))?$/,
  // Gujarati
  /^(?:(?:સામાન્ય|નોર્મલ)\s+(?:શ્રેણી|રેન્જ)|(?:સામાન્ય|નોર્મલ)|(?:શ્રેણી|રેન્જ))\s+(-?\d+(?:\.\d+)?)\s+(?:થી|to)\s+(-?\d+(?:\.\d+)?)(?:\s+સુધી)?(?:\s+(?:છે|રાખો|સેટ કરો|કરો))?$/,
  /^(?:(?:સામાન્ય|નોર્મલ)\s+(?:શ્રેણી|રેન્જ)|(?:સામાન્ય|નોર્મલ)|(?:શ્રેણી|રેન્જ))\s+(-?\d+(?:\.\d+)?)\s*[-–—]\s*(-?\d+(?:\.\d+)?)(?:\s+(?:છે|રાખો|સેટ કરો|કરો))?$/,
  /^(?:(?:સામાન્ય|નોર્મલ)\s+(?:શ્રેણી|રેન્જ)|(?:સામાન્ય|નોર્મલ)|(?:શ્રેણી|રેન્જ))\s+(-?\d+(?:\.\d+)?)\s+અને\s+(-?\d+(?:\.\d+)?)\s+વચ્ચે(?:\s+(?:છે|રાખો|સેટ કરો|કરો))?$/,
  /^(-?\d+(?:\.\d+)?)\s+થી\s+(-?\d+(?:\.\d+)?)(?:\s+સુધી)?(?:\s+(?:છે|રાખો|સેટ કરો|કરો))?$/,
  /^(-?\d+(?:\.\d+)?)\s+અને\s+(-?\d+(?:\.\d+)?)\s+વચ્ચે(?:\s+(?:છે|રાખો|સેટ કરો|કરો))?$/,
];

const ABOVE_PATTERNS: readonly RegExp[] = [
  /^(?:(?:set\s+)?(?:(?:the\s+)?normal\s+range|normal(?:\s+is)?|(?:the\s+)?range(?:\s+is)?)\s+(?:(?:is|to)\s+)?)?(?:above|at\s+least|over|greater\s+than|more\s+than)\s+(-?\d+(?:\.\d+)?)$/,
  /^(?:(?:set\s+)?(?:(?:the\s+)?normal\s+range|normal(?:\s+is)?|(?:the\s+)?range(?:\s+is)?)\s+(?:(?:is|to)\s+)?)?(-?\d+(?:\.\d+)?)\s+(?:or\s+above|or\s+more|and\s+above|and\s+up)$/,
  /^(?:(?:(?:सामान्य|नॉर्मल)\s+(?:सीमा|रेंज)|(?:सामान्य|नॉर्मल)|(?:सीमा|रेंज))\s+)?(-?\d+(?:\.\d+)?)\s+से\s+(?:ऊपर|अधिक|ज़्यादा|ज्यादा)(?:\s+(?:है|रखें|सेट करें|सेट करो|करें|करो))?$/,
  /^(?:(?:(?:सामान्य|नॉर्मल)\s+(?:सीमा|रेंज)|(?:सामान्य|नॉर्मल)|(?:सीमा|रेंज))\s+)?कम\s+से\s+कम\s+(-?\d+(?:\.\d+)?)(?:\s+(?:है|रखें|सेट करें|सेट करो|करें|करो))?$/,
  /^(?:(?:(?:સામાન્ય|નોર્મલ)\s+(?:શ્રેણી|રેન્જ)|(?:સામાન્ય|નોર્મલ)|(?:શ્રેણી|રેન્જ))\s+)?(-?\d+(?:\.\d+)?)\s+થી\s+(?:ઉપર|વધુ|વધારે)(?:\s+(?:છે|રાખો|સેટ કરો|કરો))?$/,
  /^(?:(?:(?:સામાન્ય|નોર્મલ)\s+(?:શ્રેણી|રેન્જ)|(?:સામાન્ય|નોર્મલ)|(?:શ્રેણી|રેન્જ))\s+)?ઓછામાં\s+ઓછું\s+(-?\d+(?:\.\d+)?)(?:\s+(?:છે|રાખો|સેટ કરો|કરો))?$/,
];

const BELOW_PATTERNS: readonly RegExp[] = [
  /^(?:(?:set\s+)?(?:(?:the\s+)?normal\s+range|normal(?:\s+is)?|(?:the\s+)?range(?:\s+is)?)\s+(?:(?:is|to)\s+)?)?(?:below|under|at\s+most|less\s+than)\s+(-?\d+(?:\.\d+)?)$/,
  /^(?:(?:set\s+)?(?:(?:the\s+)?normal\s+range|normal(?:\s+is)?|(?:the\s+)?range(?:\s+is)?)\s+(?:(?:is|to)\s+)?)?(-?\d+(?:\.\d+)?)\s+(?:or\s+below|or\s+less|and\s+below|and\s+under)$/,
  /^(?:(?:(?:सामान्य|नॉर्मल)\s+(?:सीमा|रेंज)|(?:सामान्य|नॉर्मल)|(?:सीमा|रेंज))\s+)?(-?\d+(?:\.\d+)?)\s+से\s+(?:नीचे|कम)(?:\s+(?:है|रखें|सेट करें|सेट करो|करें|करो))?$/,
  /^(?:(?:(?:सामान्य|नॉर्मल)\s+(?:सीमा|रेंज)|(?:सामान्य|नॉर्मल)|(?:सीमा|रेंज))\s+)?(?:अधिकतम|ज़्यादा\s+से\s+ज़्यादा|ज्यादा\s+से\s+ज्यादा)\s+(-?\d+(?:\.\d+)?)(?:\s+(?:है|रखें|सेट करें|सेट करो|करें|करो))?$/,
  /^(?:(?:(?:સામાન્ય|નોર્મલ)\s+(?:શ્રેણી|રેન્જ)|(?:સામાન્ય|નોર્મલ)|(?:શ્રેણી|રેન્જ))\s+)?(-?\d+(?:\.\d+)?)\s+થી\s+(?:નીચે|ઓછું|ઓછા)(?:\s+(?:છે|રાખો|સેટ કરો|કરો))?$/,
  /^(?:(?:(?:સામાન્ય|નોર્મલ)\s+(?:શ્રેણી|રેન્જ)|(?:સામાન્ય|નોર્મલ)|(?:શ્રેણી|રેન્જ))\s+)?વધુમાં\s+વધુ\s+(-?\d+(?:\.\d+)?)(?:\s+(?:છે|રાખો|સેટ કરો|કરો))?$/,
];

const BARE_RANGE_ATTEMPT_PATTERNS: readonly RegExp[] = [
  /^(?:set\s+)?(?:the\s+)?normal\s+range\s*$/,
  /^set\s+(?:the\s+)?range\s*$/,
  /^(?:above|below)\s*$/,
  /^(?:सामान्य|नॉर्मल)\s+(?:सीमा|रेंज)\s*$/,
  /^(?:સામાન્ય|નોર્મલ)\s+(?:શ્રેણી|રેન્જ)\s*$/,
];

const HAS_STANDALONE_NUMBER = /(?:^|\s)-?\d+(?:\.\d+)?(?=\s|$|[-–—])/;

const NUMERIC_RANGE_ATTEMPT_PATTERNS: readonly RegExp[] = [
  /^(?:set\s+)?(?:(?:the\s+)?normal\s+range|normal(?:\s+is)?|(?:the\s+)?range(?:\s+is)?)\s+(?:(?:is|to)\s+)?(?:(?:between|from)\s+)?(?:-?\d|\S+\s+(?:to|through|till|until|-|–|—)\s+-?\d)/,
  /^(?:सामान्य|नॉर्मल)\s+(?:सीमा|रेंज)\s+(?:(?:से\s+)?-?\d|\S+\s+(?:से|और|के बीच|ऊपर|नीचे)\s+-?\d)/,
  /^(?:સામાન્ય|નોર્મલ)\s+(?:શ્રેણી|રેન્જ)\s+(?:(?:થી\s+)?-?\d|\S+\s+(?:થી|અને|વચ્ચે|ઉપર|નીચે)\s+-?\d)/,
];

const EXPLICIT_RANGE_KEYWORD = /(?:range|normal|सीमा|रेंज|सामान्य|नॉर्मल|શ્રેણી|રેન્જ|સામાન્ય|નોર્મલ)/;
const EXPLICIT_SUMMARY_KEYWORD = /(?:range|normal|सीमा|रेंज|सामान्य|नॉर्मल|स्तंभ|बार|શ્રેણી|રેન્જ|સામાન્ય|નોર્મલ|સ્તંભ|બાર)/;

export interface MatchRangeOptions {
  /** When true (non-bar scenes), ignore bare interval/comparison phrases without a range/normal keyword. */
  readonly explicitOnly?: boolean;
}

/**
 * Match a whole clear Range Check voice/typed phrase across en, hi, gu.
 * Returns null for non-range phrases (including Ask questions) so they are never swallowed.
 * Never throws.
 */
export function matchRangeInput(input: string, opts: MatchRangeOptions = {}): RangeCommand | null {
  if (typeof input !== 'string') return null;
  const norm = normalizePhrase(input);
  if (norm === '') return null;

  const explicitOnly = opts?.explicitOnly === true;
  const hadQuestionMark = typeof input === 'string' && input.trim().endsWith('?');

  for (const re of CLEAR_PATTERNS) {
    if (re.test(norm)) return { kind: 'clear' };
  }

  if (!explicitOnly || EXPLICIT_SUMMARY_KEYWORD.test(norm)) {
    for (const re of SUMMARY_PATTERNS) {
      if (re.test(norm)) return { kind: 'summary' };
    }
  }

  if (QUESTION_START.test(norm) || QUESTION_WH.test(norm)) {
    return null;
  }

  const allowValuePatterns = !explicitOnly || EXPLICIT_RANGE_KEYWORD.test(norm);
  if (allowValuePatterns) {
    for (const re of TWO_SIDED_PATTERNS) {
      const m = re.exec(norm);
      if (!m) continue;
      const lo = parseNumToken(m[1]);
      const hi = parseNumToken(m[2]);
      if (lo !== null && hi !== null && lo < hi) {
        return { kind: 'set', range: { lo, hi } };
      }
      return { kind: 'invalid' };
    }

    for (const re of ABOVE_PATTERNS) {
      const m = re.exec(norm);
      if (!m) continue;
      const lo = parseNumToken(m[1]);
      if (lo !== null) {
        return { kind: 'set', range: { lo, hi: null } };
      }
      return { kind: 'invalid' };
    }

    for (const re of BELOW_PATTERNS) {
      const m = re.exec(norm);
      if (!m) continue;
      const hi = parseNumToken(m[1]);
      if (hi !== null) {
        return { kind: 'set', range: { lo: null, hi } };
      }
      return { kind: 'invalid' };
    }
  }

  if (hadQuestionMark) {
    return null;
  }

  if (allowValuePatterns) {
    for (const re of BARE_RANGE_ATTEMPT_PATTERNS) {
      if (re.test(norm)) return { kind: 'invalid' };
    }

    if (HAS_STANDALONE_NUMBER.test(norm)) {
      for (const re of NUMERIC_RANGE_ATTEMPT_PATTERNS) {
        if (re.test(norm)) return { kind: 'invalid' };
      }
    }
  }

  return null;
}

/**
 * Parse a valid normal range from a whole phrase, or return null when invalid, unclear,
 * `lo >= hi`, or not a range-setting phrase. Never throws.
 */
export function parseRange(input: string): NormalRange | null {
  const cmd = matchRangeInput(input);
  return cmd?.kind === 'set' ? cmd.range : null;
}

/**
 * Classify a single numeric bar value against a normal range.
 * Boundary values (`value === lo` or `value === hi`) count as `'in'`.
 * Missing or non-finite values return `'unknown'`.
 */
export function classifyBarValue(
  value: unknown,
  range: NormalRange,
): { readonly status: RangeStatus; readonly by: number | null } {
  if (!isFiniteNum(value) || !isValidRange(range)) {
    return { status: 'unknown', by: null };
  }
  if (range.lo !== null && value < range.lo) {
    return { status: 'below', by: cleanFloat(range.lo - value) };
  }
  if (range.hi !== null && value > range.hi) {
    return { status: 'above', by: cleanFloat(value - range.hi) };
  }
  return { status: 'in', by: null };
}

/**
 * Summarize a bar_chart scene against a normal range without mutating the scene.
 * Refuses graphs, geometry, unknown, and Raw Mode scenes.
 */
export function summarizeRange(
  scene: DiagramScene | null | undefined,
  range: NormalRange,
  opts: { raw?: boolean } = {},
): RangeSummary {
  if (opts?.raw === true) {
    return { available: false, reason: 'raw' };
  }
  if (!scene || typeof scene !== 'object' || scene.kind !== 'bar_chart') {
    return { available: false, reason: 'notBarChart' };
  }

  const rawBars = Array.isArray(scene.bars) ? scene.bars : [];
  const items: ClassifiedBar[] = [];
  const outOfRange: ClassifiedBar[] = [];
  const noValue: ClassifiedBar[] = [];

  let inCount = 0;
  let aboveCount = 0;
  let belowCount = 0;
  let unknownCount = 0;

  rawBars.forEach((rawBar, i) => {
    if (!rawBar || typeof rawBar !== 'object') {
      const unknownItem: ClassifiedBar = {
        id: String(i + 1),
        name: null,
        index: i + 1,
        value: null,
        status: 'unknown',
        by: null,
      };
      unknownCount += 1;
      items.push(unknownItem);
      noValue.push(unknownItem);
      return;
    }

    const r = rawBar as { id?: unknown; label?: unknown; value?: unknown };
    const id = typeof r.id === 'string' ? r.id : String(i + 1);
    const label = typeof r.label === 'string' ? r.label : undefined;
    const name = barSpeakableName(label, id);
    const value = isFiniteNum(r.value) ? r.value : null;
    const cls = classifyBarValue(value, range);

    const item: ClassifiedBar = {
      id,
      name,
      index: i + 1,
      value,
      status: cls.status,
      by: cls.by,
    };
    items.push(item);

    switch (cls.status) {
      case 'in':
        inCount += 1;
        break;
      case 'above':
        aboveCount += 1;
        outOfRange.push(item);
        break;
      case 'below':
        belowCount += 1;
        outOfRange.push(item);
        break;
      case 'unknown':
        unknownCount += 1;
        noValue.push(item);
        break;
    }
  });

  return {
    available: true,
    total: items.length,
    inCount,
    aboveCount,
    belowCount,
    unknownCount,
    items,
    outOfRange,
    noValue,
  };
}
