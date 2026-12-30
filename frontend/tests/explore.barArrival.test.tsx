// @vitest-environment jsdom
/**
 * "Arrived at Q2." after Guide me on a bar chart must be heard in full. The bar's own description
 * must wait behind it, as the corner's sentence does on a triangle (see explore.arrivalSpeech).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import barchartJson from '../public/samples/barchart.json';
import type { DiagramScene } from '../src/core/scene';
import { WebSpeechDriver, type UtteranceLike } from '../src/drivers/speech';
import { t } from '../src/i18n';
import { setupRigEnv, SIZE, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const barchart = barchartJson as unknown as DiagramScene;

class FakeSynth {
  heard: string[] = [];
  cut: string[] = [];
  private queue: UtteranceLike[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly onSpeaking: (speaking: boolean) => void) {}
  get speaking(): boolean {
    return this.queue.length > 0;
  }
  speak(u: never): void {
    this.queue.push(u as UtteranceLike);
    if (this.queue.length === 1) this.play();
    this.onSpeaking(true);
  }
  cancel(): void {
    clearTimeout(this.timer);
    this.cut.push(...this.queue.map((u) => (u as unknown as { text: string }).text));
    this.queue = [];
    this.onSpeaking(false);
  }
  private play(): void {
    this.timer = setTimeout(() => {
      const u = this.queue.shift()!;
      this.heard.push((u as unknown as { text: string }).text);
      if (this.queue.length > 0) this.play();
      this.onSpeaking(this.speaking);
    }, 1500);
  }
}

function useRealSpeech(rig: Rig): FakeSynth {
  const synth = new FakeSynth(rig.setSpeaking);
  const driver = new WebSpeechDriver({
    synth,
    createUtterance: (text) => ({ text, lang: '', rate: 1 }) as unknown as UtteranceLike,
  });
  rig.speak.mockImplementation((text: string, lang?: string, options?: { queue?: boolean }) =>
    driver.speak(text, lang, options),
  );
  rig.stopSpeaking.mockImplementation(() => driver.stopSpeaking());
  return synth;
}

const at = (rig: Rig, kind: 'down' | 'move' | 'up', [x, y]: readonly [number, number]) =>
  rig[kind](x * SIZE, y * SIZE);

function isGuiding(rig: Rig): boolean {
  return rig.container.querySelector('.gt-explore--guiding') !== null;
}

/** Q2 bar, centre of its body in scene coordinates. */
const Q2 = [0.395, 0.645] as const;
const arrived = () => t('guide.arrived').replace('{label}', 'Q2');

describe('arrival speech on a bar (Q2)', () => {
  beforeEach(setupRigEnv);
  afterEach(teardownRigEnv);

  it('after Guide me reaches Q2, "Arrived at Q2." is not cut off by the bar description', async () => {
    await withExplore({ scene: barchart, guide: true }, async (rig) => {
      rig.openAsk();
      await rig.resolveListen('take me to Q2');
      await rig.flush();
      expect(isGuiding(rig)).toBe(true);
      const synth = useRealSpeech(rig);
      at(rig, 'down', [0.1, 0.1]);
      for (let i = 1; i <= 20; i++) {
        rig.advance(150);
        at(rig, 'move', [0.1 + ((Q2[0] - 0.1) * i) / 20, 0.1 + ((Q2[1] - 0.1) * i) / 20]);
      }
      expect(isGuiding(rig)).toBe(false);
      rig.advance(6000);
      expect(synth.cut).not.toContain(arrived());
      const idx = synth.heard.indexOf(arrived());
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(synth.heard.slice(idx + 1)).toEqual(['Q2, 25']);
    });
  });

  // Labels can repeat or be empty, so the bar must not be found by its label.
  it.each(['Q2', ''])('the tallest bar labelled "%s": its arrival is not cut off either', async (label) => {
    const scene = { ...barchart, bars: barchart.bars!.map((b) => (b.id === 'q4' ? { ...b, label } : b)) };
    await withExplore({ scene, guide: true }, async (rig) => {
      rig.openAsk();
      await rig.resolveListen('take me to the tallest bar');
      await rig.flush();
      expect(isGuiding(rig)).toBe(true);
      const synth = useRealSpeech(rig);
      const q4 = [0.795, 0.59] as const;
      at(rig, 'down', [0.1, 0.1]);
      for (let i = 1; i <= 20; i++) {
        rig.advance(150);
        at(rig, 'move', [0.1 + ((q4[0] - 0.1) * i) / 20, 0.1 + ((q4[1] - 0.1) * i) / 20]);
      }
      expect(isGuiding(rig)).toBe(false);
      rig.advance(6000);
      const start = t('guide.arrived').split('{label}')[0]!;
      expect(synth.cut.filter((l) => l.startsWith(start))).toEqual([]);
      expect(synth.heard.filter((l) => l.startsWith(start))).toHaveLength(1);
    });
  });
});
