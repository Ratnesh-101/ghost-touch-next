// @vitest-environment jsdom
/**
 * Open item (docs/BUILD_LOG.md, 2026-12-28): a second finger touches during "Arrived at C.", then
 * the resting finger lifts. The arrival must not be cut 300 ms after that lift.
 */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import type { DiagramScene } from '../src/core/scene';
import { setLang, t } from '../src/i18n';
import { cornerCompass } from '../src/flow/explore';
import { setupRigEnv, SIZE, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;
const C = [0.25, 0.85] as const;
const FAR = [0.6, 0.3] as const;

// Same fake synth as explore.arrivalSpeech.test.tsx: plays its queue in time and records cut lines.
class FakeSynth {
  heard: string[] = [];
  cut: string[] = [];
  private queue: string[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private readonly onSpeaking: (speaking: boolean) => void) {}
  get speaking(): boolean {
    return this.queue.length > 0;
  }
  speak(text: string): void {
    this.queue.push(text);
    if (this.queue.length === 1) this.play();
    this.onSpeaking(true);
  }
  cancel(): void {
    clearTimeout(this.timer);
    this.cut.push(...this.queue);
    this.queue = [];
    this.onSpeaking(false);
  }
  private play(): void {
    this.timer = setTimeout(() => {
      this.heard.push(this.queue.shift()!);
      if (this.queue.length > 0) this.play();
      this.onSpeaking(this.speaking);
    }, 1500);
  }
}

function useFakeSpeech(rig: Rig): FakeSynth {
  const synth = new FakeSynth(rig.setSpeaking);
  rig.speak.mockImplementation((text: string) => synth.speak(text));
  rig.stopSpeaking.mockImplementation(() => synth.cancel());
  return synth;
}

const at = (rig: Rig, kind: 'down' | 'move' | 'up', [x, y]: readonly [number, number], dx = 0, dy = 0) =>
  rig[kind](x * SIZE + dx, y * SIZE + dy);
const arrived = () => t('guide.arrived').replace('{label}', 'C');
const corner = (id: string) => `${id}. ${cornerCompass(triangle, id, null, false)}`;
const count = (lines: string[], text: string) => lines.filter((l) => l === text).length;

/** Same guided walk to C as explore.arrivalSpeech.test.tsx (Draw, Done, Guide me, then "Guiding to C."). */
async function guideToC(rig: Rig): Promise<FakeSynth> {
  rig.openAsk();
  await rig.resolveListen(t('drawBack.phrases').split(',')[0]!);
  await rig.flush();
  const corners = [[0.15, 0.25], [0.6, 0.85], [0.4125, 0.85], [0.15, 0.25]] as const;
  at(rig, 'down', corners[0]);
  for (let k = 1; k < corners.length; k++) {
    const [a, b] = [corners[k - 1]!, corners[k]!];
    for (let i = 1; i <= 4; i++) {
      at(rig, 'move', [a[0] + ((b[0] - a[0]) * i) / 4, a[1] + ((b[1] - a[1]) * i) / 4]);
    }
  }
  at(rig, 'up', corners[3]);
  act(() => rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-draw-done"]')!.click());
  const synth = useFakeSpeech(rig);
  act(() => rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-guide-me"]')!.click());
  rig.advance(3000);
  synth.heard = [];
  synth.cut = [];
  return synth;
}

describe.each(['en'] as const)('arrival speech with a second finger (%s)', (lang) => {
  beforeEach(() => {
    setupRigEnv();
    setLang(lang);
  });
  afterEach(() => {
    setLang('en');
    teardownRigEnv();
  });

  it('21. a second finger touches and lifts while the resting finger stays on C; lifting the resting finger does not cut "Arrived at C."', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      at(rig, 'down', FAR);
      rig.advance(3000);
      at(rig, 'move', C);
      rig.advance(300);
      rig.down(300, 40, 2);
      rig.advance(100);
      rig.up(300, 40, 2);
      rig.advance(100);
      at(rig, 'up', C);
      rig.advance(6000);
      expect(synth.cut).toEqual([]);
      expect(count(synth.heard, arrived())).toBe(1);
      expect(synth.heard).toContain(corner('C'));
    });
  });

  it('22. once something else has been said, lifting goes quiet as usual', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      at(rig, 'down', FAR);
      rig.advance(3000);
      at(rig, 'move', C);
      rig.advance(300);
      rig.down(300, 40, 2);
      rig.up(300, 40, 2);
      rig.advance(8000);
      at(rig, 'move', [0.7, 0.85]); // on to corner B
      rig.advance(200);
      at(rig, 'up', [0.7, 0.85]);
      rig.advance(1000);
      expect(synth.cut).toContain(corner('B'));
    });
  });
});
