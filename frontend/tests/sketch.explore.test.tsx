// @vitest-environment jsdom
/**
 * Sound Sketch ("Hear the shape") in the real Explore screen with fake drivers and fake timers.
 * Plays through setGuideTone / playClick, speaks the count only after the tone is off, and cancels
 * cleanly (tone off, no late speech) on a touch, Ask, a hidden tab, a scene change and pressing again.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import triangleJson from '../public/samples/triangle.json';
import sineJson from '../public/samples/sine.json';
import barchartJson from '../public/samples/barchart.json';
import type { DiagramScene } from '../src/core/scene';
import { SKETCH_MAX_MS } from '../src/core/sketch';
import { parseExploreCommand } from '../src/flow/commands';
import { setLang, tables } from '../src/i18n';
import { setupRigEnv, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;
const barchart = barchartJson as unknown as DiagramScene;

function sketchButton(rig: Rig): HTMLButtonElement | null {
  return rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-sketch"]');
}
function press(rig: Rig): void {
  const b = sketchButton(rig);
  if (!b) throw new Error('no Hear the shape button');
  act(() => b.click());
}
const lastGuideTone = (rig: Rig): unknown[] | undefined => rig.setGuideTone.mock.calls.at(-1);

beforeEach(() => {
  setupRigEnv();
  setLang('en');
});
afterEach(() => {
  setLang('en');
  teardownRigEnv();
});

describe('Hear the shape button', () => {
  it('has an accessible name and plays the triangle, then says 3 corners after the tone stops', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      const b = sketchButton(rig)!;
      expect(b.getAttribute('aria-label')).toBe('Hear the shape');
      rig.clearCalls();
      press(rig);
      expect(rig.stopSpeaking).toHaveBeenCalled();
      rig.advance(1000);
      const tones = rig.setGuideTone.mock.calls.filter((c) => c[0] !== null);
      expect(tones.length).toBeGreaterThan(5);
      expect(rig.playClick.mock.calls.length).toBeGreaterThanOrEqual(1);
      expect(rig.spoken()).toEqual([]);
      rig.advance(SKETCH_MAX_MS);
      expect(rig.playClick).toHaveBeenCalledTimes(3);
      expect(rig.spoken()).toEqual(['3 corners']);
      expect(lastGuideTone(rig)?.[0]).toBeNull();
      expect(rig.vibrations()).toEqual([]);
    });
  });

  it('bar chart says 4 bars; sine says its one peak', async () => {
    await withExplore({ scene: barchart }, (rig) => {
      rig.clearCalls();
      press(rig);
      rig.advance(SKETCH_MAX_MS + 100);
      expect(rig.spoken()).toEqual(['4 bars']);
      expect(rig.playClick).toHaveBeenCalledTimes(4);
    });
    await withExplore({ scene: sine }, (rig) => {
      rig.clearCalls();
      press(rig);
      rig.advance(SKETCH_MAX_MS + 100);
      expect(rig.spoken()).toEqual([tables.en['landmark.count.peak.one']]);
    });
  });

  it('pressing again stops it: tone off, "stopped" said, no late count', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      press(rig);
      rig.advance(800);
      rig.clearCalls();
      press(rig);
      expect(lastGuideTone(rig)?.[0]).toBeNull();
      expect(rig.spoken()).toEqual([tables.en['sketch.stopped']]);
      const n = rig.setGuideTone.mock.calls.length;
      rig.advance(SKETCH_MAX_MS + 500);
      expect(rig.setGuideTone.mock.calls.length).toBe(n);
      expect(rig.spoken()).toEqual([tables.en['sketch.stopped']]);
    });
  });

  it('a touch on the canvas stops it with no late speech', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      press(rig);
      rig.advance(800);
      rig.down(10, 10);
      rig.up(10, 10);
      expect(rig.setGuideTone.mock.calls.some((c) => c[0] === null)).toBe(true);
      rig.clearCalls();
      rig.setGuideTone.mockClear();
      rig.advance(SKETCH_MAX_MS + 500);
      expect(rig.spoken()).not.toContain('3 corners');
      expect(rig.setGuideTone.mock.calls.filter((c) => c[0] !== null)).toEqual([]);
    });
  });

  it('Ask stops it', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      press(rig);
      rig.advance(800);
      rig.openAsk();
      rig.setGuideTone.mockClear();
      rig.advance(SKETCH_MAX_MS + 500);
      expect(rig.spoken()).not.toContain('3 corners');
      expect(rig.setGuideTone.mock.calls.filter((c) => c[0] !== null)).toEqual([]);
    });
  });

  it('a hidden tab stops it', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      press(rig);
      rig.advance(800);
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      try {
        act(() => {
          document.dispatchEvent(new Event('visibilitychange'));
        });
      } finally {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      }
      rig.setGuideTone.mockClear();
      rig.clearCalls();
      rig.advance(SKETCH_MAX_MS + 500);
      expect(rig.spoken()).not.toContain('3 corners');
      expect(rig.setGuideTone.mock.calls.filter((c) => c[0] !== null)).toEqual([]);
    });
  });

  it('a scene change stops it', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      press(rig);
      rig.advance(800);
      await rig.rerender(barchart);
      rig.setGuideTone.mockClear();
      rig.clearCalls();
      rig.advance(SKETCH_MAX_MS + 500);
      expect(rig.spoken()).not.toContain('3 corners');
      expect(rig.setGuideTone.mock.calls.filter((c) => c[0] !== null)).toEqual([]);
    });
  });

  it('the canvas keeps its attributes while playing', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      const c = rig.container.querySelector('canvas')!;
      const before = [c.getAttribute('width'), c.getAttribute('height'), c.getAttribute('style')];
      press(rig);
      rig.advance(1500);
      expect([c.getAttribute('width'), c.getAttribute('height'), c.getAttribute('style')]).toEqual(before);
    });
  });
});

describe('review findings (SKETCH_REVIEW_agy): cancellation gaps', () => {
  it('finding 4a: a finger already down that moves stops it', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      rig.down(100, 100);
      press(rig);
      rig.advance(600);
      rig.move(120, 120);
      rig.setGuideTone.mockClear();
      rig.clearCalls();
      rig.advance(SKETCH_MAX_MS + 500);
      expect(rig.spoken()).not.toContain('3 corners');
      expect(rig.setGuideTone.mock.calls.filter((c) => c[0] !== null)).toEqual([]);
      rig.up(120, 120);
    });
  });

  it('finding 4b: TalkBack focus on a diagram feature stops it', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      press(rig);
      rig.advance(600);
      const feature = rig.container.querySelector<HTMLElement>('[data-testid="explore-a11y-tree"] button');
      expect(feature).not.toBeNull();
      act(() => feature!.focus());
      rig.setGuideTone.mockClear();
      rig.clearCalls();
      rig.advance(SKETCH_MAX_MS + 500);
      expect(rig.spoken()).not.toContain('3 corners');
      expect(rig.setGuideTone.mock.calls.filter((c) => c[0] !== null)).toEqual([]);
    });
  });

  it('finding 5: the lift quiet timer does not cut off "not available" said right after a lift', async () => {
    await withExplore({ scene: triangle, isRaw: true }, async (rig) => {
      rig.down(100, 100);
      rig.up(100, 100);
      rig.openAsk();
      await rig.resolveListen('hear the shape');
      await rig.flush();
      const said = rig.speak.mock.calls.findIndex((c) => c[0] === tables.en['sketch.unavailable']);
      expect(said).toBeGreaterThanOrEqual(0);
      const saidOrder = rig.speak.mock.invocationCallOrder[said]!;
      rig.advance(500);
      const laterStops = rig.stopSpeaking.mock.invocationCallOrder.filter((o) => o > saidOrder);
      expect(laterStops).toEqual([]);
    });
  });

  it('finding 5: nor "stopped" said right after a lift', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      press(rig);
      rig.advance(600);
      rig.down(100, 100); // stops the sketch (any touch)
      rig.up(100, 100);
      press(rig); // starts again
      press(rig); // stops: "stopped" is said
      const said = rig.speak.mock.calls.findIndex((c) => c[0] === tables.en['sketch.stopped']);
      expect(said).toBeGreaterThanOrEqual(0);
      const saidOrder = rig.speak.mock.invocationCallOrder[said]!;
      rig.advance(500);
      expect(rig.stopSpeaking.mock.invocationCallOrder.filter((o) => o > saidOrder)).toEqual([]);
    });
  });
});

describe('voice and typed command', () => {
  it('"hear the shape" by voice plays it', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      rig.openAsk();
      await rig.resolveListen('hear the shape');
      await rig.flush();
      rig.clearCalls();
      rig.advance(SKETCH_MAX_MS + 100);
      expect(rig.spoken()).toEqual(['3 corners']);
    });
  });

  it('Raw Mode: no button, and the command honestly says it is unavailable', async () => {
    await withExplore({ scene: triangle, isRaw: true }, async (rig) => {
      expect(sketchButton(rig)).toBeNull();
      rig.openAsk();
      rig.clearCalls();
      await rig.resolveListen('hear the shape');
      await rig.flush();
      expect(rig.spoken()).toEqual([tables.en['sketch.unavailable']]);
      rig.advance(SKETCH_MAX_MS + 100);
      expect(rig.setGuideTone.mock.calls.filter((c) => c[0] !== null)).toEqual([]);
    });
  });

  it('only whole phrases match, in en / hi / gu; questions go to Ask', () => {
    for (const p of ['hear the shape', 'Hear the shape.', 'sound sketch', 'आकार सुनाओ', 'આકાર સંભળાવો']) {
      expect(parseExploreCommand(p).type, p).toBe('sound_sketch');
    }
    for (const q of [
      'what shape is it',
      'can I hear the shape of the curve',
      'hear the shape again please',
      'what is the shape',
      'shape',
      'hear',
      'इस आकार का नाम क्या है',
      'આ આકારનું નામ શું છે',
    ]) {
      expect(parseExploreCommand(q).type, q).not.toBe('sound_sketch');
    }
  });
});

describe('Help and strings', () => {
  function pressHelp(rig: Rig): string {
    const b = rig.container.querySelector<HTMLButtonElement>('.gt-explore__help')!;
    rig.clearCalls();
    act(() => b.click());
    return rig.spoken()[0] ?? '';
  }

  it('Help names it on graphs and bar charts, not on geometry (fixed by older oracles)', async () => {
    await withExplore({ scene: barchart }, (rig) => {
      expect(pressHelp(rig)).toContain(tables.en['help.sketch']);
    });
    await withExplore({ scene: sine }, (rig) => {
      expect(pressHelp(rig)).toContain(tables.en['help.sketch']);
    });
    await withExplore({ scene: triangle }, (rig) => {
      expect(pressHelp(rig)).not.toContain(tables.en['help.sketch']);
    });
  });

  it('every new string exists in en, hi and gu, and hi / gu differ from English', () => {
    for (const k of ['sketch.button', 'sketch.phrases', 'sketch.playing', 'sketch.stopped', 'sketch.unavailable', 'help.sketch']) {
      for (const lang of ['en', 'hi', 'gu'] as const) expect((tables[lang][k] ?? '').trim(), `${lang} ${k}`).not.toBe('');
      expect(tables.hi[k]).not.toBe(tables.en[k]);
      expect(tables.gu[k]).not.toBe(tables.en[k]);
    }
  });
});
