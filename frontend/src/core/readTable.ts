/**
 * Pure "Read table" logic: builds an ordered, offline table of values for bar charts
 * (bars left-to-right by x0) and function graphs (peaks, troughs, and x-axis crossings
 * left-to-right by x via `core/landmarks.ts`).
 *
 * Pure core (tech.md rule 1): no DOM, React, browser API, or i18n import.
 * Total: arbitrary junk input never throws. Never invents numeric values that are not in the data.
 */

import { findLandmarks, type LandmarkConfidence, type LandmarkKind } from './landmarks';
import type { DiagramScene } from './scene';
import { speakableName } from './speakable';

/** Maximum number of entries read aloud before summarizing the remaining count. */
export const READ_TABLE_CAP = 20;

export interface TableBarEntry {
  readonly index: number;
  readonly id: string;
  readonly name: string | null;
  readonly value: number | null;
}

export interface TableLandmarkEntry {
  readonly index: number;
  readonly kind: LandmarkKind;
  readonly x: number;
  readonly y: number;
  readonly confidence: LandmarkConfidence;
}

export type ReadTableResult =
  | { readonly available: false; readonly reason: 'raw' | 'unsupported' | 'empty' }
  | {
      readonly available: true;
      readonly kind: 'bar_chart';
      readonly total: number;
      readonly items: readonly TableBarEntry[];
      readonly hiddenCount: number;
    }
  | {
      readonly available: true;
      readonly kind: 'function_graph';
      readonly total: number;
      readonly items: readonly TableLandmarkEntry[];
      readonly hiddenCount: number;
      readonly hasUnknownZeros: boolean;
    };

/** Short machine-style ids (b1, bar1, bar-1, bar_a) are never spoken as names, matching core/rangeCheck.ts. */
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

function normalizePhrase(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()?।॥]/g, '')
    .replace(/\s+/g, ' ');
}

const READ_TABLE_PHRASES: ReadonlySet<string> = new Set(
  [
    // English
    'read table',
    'read the table',
    'read values',
    'read the values',
    'read all values',
    'read all the values',
    'read chart values',
    'read bar values',
    'list all values',
    // Hindi (machine-translated)
    'तालिका पढ़ें',
    'तालिका पढ़ो',
    'टेबल पढ़ें',
    'टेबल पढ़ो',
    'सभी मान पढ़ें',
    'सभी मान पढ़ो',
    'सारे मान पढ़ें',
    'सारे मान पढ़ो',
    'मान पढ़ें',
    'मान पढ़ो',
    // Gujarati (machine-translated)
    'કોષ્ટક વાંચો',
    'ટેબલ વાંચો',
    'બધા મૂલ્યો વાંચો',
    'બધાં મૂલ્યો વાંચો',
    'બધા મૂલ્ય વાંચો',
    'મૂલ્યો વાંચો',
  ].map(normalizePhrase),
);

/**
 * Match a whole clear "Read table" voice/typed command across en, hi, and gu.
 * Whole-phrase match only so Ask questions are never swallowed. Never throws.
 */
export function matchReadTableCommand(input: string): boolean {
  if (typeof input !== 'string') return false;
  const norm = normalizePhrase(input);
  if (norm === '') return false;
  return READ_TABLE_PHRASES.has(norm);
}

/** Format a numeric bar value for speech: up to 2 decimals, preserving tiny non-zero readings. */
export function formatReadTableValue(n: number): string {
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

/**
 * Extract an ordered, capped table of values for a bar chart or function graph.
 * Refuses Raw Mode, unknown scenes, geometry, empty bar charts, and graphs with no landmarks.
 * Never mutates `scene` and never throws.
 */
export function buildReadTable(
  scene: DiagramScene | null | undefined,
  opts: { raw?: boolean; cap?: number } = {},
): ReadTableResult {
  try {
    if (opts?.raw === true) {
      return { available: false, reason: 'raw' };
    }
    if (!scene || typeof scene !== 'object') {
      return { available: false, reason: 'unsupported' };
    }
    if (scene.kind === 'unknown') {
      return { available: false, reason: 'raw' };
    }

    const rawCap = opts?.cap;
    const cap =
      typeof rawCap === 'number' && Number.isFinite(rawCap) && rawCap >= 1
        ? Math.floor(rawCap)
        : READ_TABLE_CAP;

    if (scene.kind === 'bar_chart') {
      const rawBars: readonly unknown[] = Array.isArray(scene.bars) ? scene.bars : [];
      const indexed = rawBars
        .map((rawBar, origIdx) => ({ rawBar, origIdx }))
        .filter(
          (entry): entry is { rawBar: Record<string, unknown>; origIdx: number } =>
            entry.rawBar !== null && typeof entry.rawBar === 'object',
        );

      if (indexed.length === 0) {
        return { available: false, reason: 'empty' };
      }

      indexed.sort((a, b) => {
        const ax = typeof a.rawBar.x0 === 'number' && Number.isFinite(a.rawBar.x0) ? a.rawBar.x0 : Infinity;
        const bx = typeof b.rawBar.x0 === 'number' && Number.isFinite(b.rawBar.x0) ? b.rawBar.x0 : Infinity;
        if (ax !== bx) return ax - bx;
        return a.origIdx - b.origIdx;
      });

      const allItems: TableBarEntry[] = indexed.map(({ rawBar }, i) => {
        const id = typeof rawBar.id === 'string' ? rawBar.id : String(i + 1);
        const label = typeof rawBar.label === 'string' ? rawBar.label : undefined;
        const name = barSpeakableName(label, id);
        const rawVal = rawBar.value;
        const value =
          typeof rawVal === 'number' && Number.isFinite(rawVal)
            ? Object.is(rawVal, -0)
              ? 0
              : rawVal
            : null;
        return { index: i + 1, id, name, value };
      });

      const items = allItems.slice(0, cap);
      return {
        available: true,
        kind: 'bar_chart',
        total: allItems.length,
        items,
        hiddenCount: allItems.length - items.length,
      };
    }

    if (scene.kind === 'function_graph') {
      const lm = findLandmarks(scene);
      if (lm === null) {
        return { available: false, reason: 'empty' };
      }
      const ordered = [...lm.peaks, ...lm.troughs, ...(lm.zeros ?? [])].sort((a, b) => a.x - b.x);
      if (ordered.length === 0) {
        return { available: false, reason: 'empty' };
      }
      const items: TableLandmarkEntry[] = ordered.slice(0, cap).map((entry, i) => ({
        index: i + 1,
        kind: entry.kind,
        x: entry.x,
        y: entry.y,
        confidence: entry.confidence,
      }));
      return {
        available: true,
        kind: 'function_graph',
        total: ordered.length,
        items,
        hiddenCount: ordered.length - items.length,
        hasUnknownZeros: lm.zeros === null,
      };
    }

    return { available: false, reason: 'unsupported' };
  } catch {
    return { available: false, reason: 'unsupported' };
  }
}

/** True when Read table can speak at least one bar or graph landmark for this scene. */
export function canReadTable(
  scene: DiagramScene | null | undefined,
  opts: { raw?: boolean } = {},
): boolean {
  return buildReadTable(scene, opts).available;
}
