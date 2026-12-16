/**
 * Unit tests for pure Read table core (`src/core/readTable.ts`) and speech formatting (`flow/commands.ts`).
 *
 * Verifies:
 * - Bar charts sorted left-to-right by x0, preserving missing values as null, never exposing machine ids.
 * - Function graphs extract peaks, troughs, and x-axis crossings in left-to-right order via `core/landmarks.ts`.
 * - Capping at 20 items (READ_TABLE_CAP) and reporting remaining count.
 * - Refusing Raw Mode, unknown scenes, geometry, empty bar charts, and flat graphs with no landmarks.
 * - Total functions: junk input never throws and never mutates the input scene.
 */
import { afterEach, describe, expect, it } from 'vitest';
import barchartJson from '../public/samples/barchart.json';
import sineJson from '../public/samples/sine.json';
import triangleJson from '../public/samples/triangle.json';
import {
  buildReadTable,
  canReadTable,
  formatReadTableValue,
  matchReadTableCommand,
  READ_TABLE_CAP,
} from '../src/core/readTable';
import type { Bar, DiagramScene } from '../src/core/scene';
import { formatReadTableSpeech } from '../src/flow/commands';
import { setLang, tables } from '../src/i18n';

const barchart = barchartJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;
const triangle = triangleJson as unknown as DiagramScene;

function deepFreeze<T>(val: T): T {
  if (val !== null && typeof val === 'object') {
    Object.freeze(val);
    for (const key of Object.keys(val as Record<string, unknown>)) {
      deepFreeze((val as Record<string, unknown>)[key]);
    }
  }
  return val;
}

afterEach(() => {
  setLang('en');
});

describe('readTable pure core', () => {
  it('sorts bars left-to-right by x0, formats values cleanly, and never mutates the scene', () => {
    const outOfOrder: DiagramScene = {
      version: 1,
      kind: 'bar_chart',
      title: 'Weekly',
      bars: [
        { id: 'wed', label: 'Wed', value: 18, x0: 0.55, x1: 0.65, y_top: 0.4, y_base: 0.9 },
        { id: 'mon', label: 'Mon', value: 12, x0: 0.1, x1: 0.2, y_top: 0.5, y_base: 0.9 },
        { id: 'tue', label: 'Tue', value: 7.5, x0: 0.3, x1: 0.4, y_top: 0.6, y_base: 0.9 },
      ],
    };
    const snapshot = JSON.stringify(outOfOrder);
    deepFreeze(outOfOrder);

    const table = buildReadTable(outOfOrder);
    expect(table.available).toBe(true);
    if (!table.available || table.kind !== 'bar_chart') return;
    expect(table.total).toBe(3);
    expect(table.hiddenCount).toBe(0);
    expect(table.items.map((b) => [b.index, b.name, b.value])).toEqual([
      [1, 'Mon', 12],
      [2, 'Tue', 7.5],
      [3, 'Wed', 18],
    ]);
    expect(JSON.stringify(outOfOrder)).toBe(snapshot);

    expect(formatReadTableSpeech(outOfOrder)).toBe(
      'Bar 1 of 3: Mon, 12. Bar 2 of 3: Tue, 7.5. Bar 3 of 3: Wed, 18. Total 3 bars.',
    );
  });

  it('never leaks machine-style bar ids and reports missing values without inventing numbers', () => {
    const scene: DiagramScene = {
      version: 1,
      kind: 'bar_chart',
      title: 'Readings',
      bars: [
        { id: 'b1', label: '', value: 12, x0: 0.1, x1: 0.2, y_top: 0.3, y_base: 0.9 },
        { id: 'raw_p9', label: '', value: Number.NaN, x0: 0.3, x1: 0.4, y_top: 0.5, y_base: 0.9 },
        { id: 'bar_3', label: 'Fri', value: 0.004, x0: 0.5, x1: 0.6, y_top: 0.8, y_base: 0.9 },
      ],
    };
    const speech = formatReadTableSpeech(scene);
    expect(speech).not.toMatch(/\bb1\b|\braw_p9\b|\bbar_3\b/);
    expect(speech).toBe(
      'Bar 1 of 3: bar 1, 12. Bar 2 of 3: bar 2, no value. Bar 3 of 3: Fri, 0.004. Total 3 bars.',
    );
  });

  it('handles singular 1-bar chart cleanly', () => {
    const single: DiagramScene = {
      version: 1,
      kind: 'bar_chart',
      bars: [{ id: 'q1', label: 'Q1', value: 42, x0: 0.2, x1: 0.4, y_top: 0.3, y_base: 0.9 }],
    };
    expect(formatReadTableSpeech(single)).toBe('Bar 1 of 1: Q1, 42. Total 1 bar.');
  });

  it('reads function_graph landmarks (peaks, troughs, x-axis crossings) left-to-right without inventing numbers', () => {
    const table = buildReadTable(sine);
    expect(table.available).toBe(true);
    if (!table.available || table.kind !== 'function_graph') return;
    expect(table.total).toBe(5);
    expect(table.items.map((l) => l.kind)).toEqual(['zero', 'peak', 'zero', 'trough', 'zero']);
    expect(table.hasUnknownZeros).toBe(false);

    const speech = formatReadTableSpeech(sine);
    expect(speech).toBe(
      '1 of 5: x-axis crossing, left. 2 of 5: peak, top left. 3 of 5: x-axis crossing, centre. 4 of 5: trough, bottom right. 5 of 5: x-axis crossing, right. Total 5 landmarks.',
    );
    // Must not invent numeric coordinates (only 1..5 indices/totals appear)
    expect(speech).not.toMatch(/0\.\d+/);
  });

  it('mentions missing x-axis honestly when function_graph has peaks/troughs but no x_axis_y', () => {
    const noAxis: DiagramScene = { ...sine, axes: null };
    const table = buildReadTable(noAxis);
    expect(table.available).toBe(true);
    if (!table.available || table.kind !== 'function_graph') return;
    expect(table.hasUnknownZeros).toBe(true);
    expect(table.items.map((l) => l.kind)).toEqual(['peak', 'trough']);

    const speech = formatReadTableSpeech(noAxis);
    expect(speech).toContain('1 of 2: peak, top left.');
    expect(speech).toContain('2 of 2: trough, bottom right.');
    expect(speech).toContain('Total 2 landmarks.');
    expect(speech).toContain(tables.en['landmark.noAxis']);
  });

  it('caps very long bar charts and graphs at 20 items and speaks how many more', () => {
    expect(READ_TABLE_CAP).toBe(20);
    const bars: Bar[] = Array.from({ length: 24 }, (_, i) => ({
      id: `item_${i + 1}`,
      label: `B${i + 1}`,
      value: i + 1,
      x0: i * 0.04,
      x1: i * 0.04 + 0.02,
      y_top: 0.2,
      y_base: 0.9,
    }));
    const longBars: DiagramScene = { version: 1, kind: 'bar_chart', bars };
    const barTable = buildReadTable(longBars);
    expect(barTable.available).toBe(true);
    if (!barTable.available || barTable.kind !== 'bar_chart') return;
    expect(barTable.total).toBe(24);
    expect(barTable.items).toHaveLength(20);
    expect(barTable.hiddenCount).toBe(4);

    const barSpeech = formatReadTableSpeech(longBars);
    expect(barSpeech).toContain('Bar 1 of 24: B1, 1.');
    expect(barSpeech).toContain('Bar 20 of 24: B20, 20.');
    expect(barSpeech).not.toContain('B21');
    expect(barSpeech).toContain('Total 24 bars. 4 more not read.');

    // Long multi-period wave with > 20 landmarks
    const manyWave: DiagramScene = {
      version: 1,
      kind: 'function_graph',
      axes: { x_axis_y: 0.5, y_axis_x: 0.05 },
      polylines: [
        {
          id: 'w',
          points: Array.from({ length: 240 }, (_, i) => {
            const x = 0.05 + (0.9 * i) / 239;
            return [x, 0.5 - 0.3 * Math.sin(((x - 0.05) / 0.9) * 14 * Math.PI)] as [number, number];
          }),
        },
      ],
    };
    const graphTable = buildReadTable(manyWave);
    expect(graphTable.available).toBe(true);
    if (!graphTable.available || graphTable.kind !== 'function_graph') return;
    expect(graphTable.total).toBeGreaterThan(20);
    expect(graphTable.items).toHaveLength(20);
    expect(graphTable.hiddenCount).toBe(graphTable.total - 20);

    const graphSpeech = formatReadTableSpeech(manyWave);
    expect(graphSpeech).toContain(`20 of ${graphTable.total}:`);
    expect(graphSpeech).not.toContain(`21 of ${graphTable.total}:`);
    expect(graphSpeech).toContain(`Total ${graphTable.total} landmarks. ${graphTable.hiddenCount} more not read.`);
  });

  it('refuses Raw Mode, unknown scenes, geometry, empty bar charts, and flat graphs', () => {
    const flatGraph: DiagramScene = {
      version: 1,
      kind: 'function_graph',
      axes: { x_axis_y: 0.8, y_axis_x: 0.1 },
      polylines: [{ id: 'f', points: [[0.1, 0.3], [0.5, 0.3], [0.9, 0.3]] }],
    };
    const emptyBar: DiagramScene = { ...barchart, bars: [] };

    for (const [scene, raw] of [
      [barchart, true],
      [sine, true],
      [{ ...barchart, kind: 'unknown' } as DiagramScene, false],
      [triangle, false],
      [emptyBar, false],
      [flatGraph, false],
    ] as const) {
      expect(canReadTable(scene, { raw })).toBe(false);
      expect(formatReadTableSpeech(scene, { raw })).toBe(tables.en['readTable.unavailable']);
    }
  });

  it('never throws on junk input in buildReadTable, matchReadTableCommand, or formatReadTableValue', () => {
    for (const junk of [null, undefined, 0, '', {}, { kind: 'bar_chart', bars: [null, 42] }]) {
      expect(() => buildReadTable(junk as unknown as DiagramScene)).not.toThrow();
    }
    for (const s of ['', '   ', 'read table???', null, undefined, 123]) {
      expect(() => matchReadTableCommand(s as unknown as string)).not.toThrow();
    }
    expect(formatReadTableValue(-0)).toBe('0');
    expect(formatReadTableValue(12.345)).toBe('12.35');
    expect(formatReadTableValue(0.0007)).toBe('0.0007');
  });
});
