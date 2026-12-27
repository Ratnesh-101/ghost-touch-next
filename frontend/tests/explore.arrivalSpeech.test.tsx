// @vitest-environment jsdom
/**
 * "Arrived at C." must be heard in full, then the corner's own sentence, once.
 * The real speech driver runs on a fake synth that plays its queue in time, so a cancelled line is
 * seen as cut off, not only as a call to speak().
 */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import type { DiagramScene } from '../src/core/scene';
import { WebSpeechDriver, type UtteranceLike } from '../src/drivers/speech';
import { cornerCompass, lineName } from '../src/flow/explore';
import { setLang, t, type Lang } from '../src/i18n';
import { setupRigEnv, SIZE, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;
const C = [0.25, 0.85] as const;
const B = [0.7, 0.85] as const;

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

const at = (rig: Rig, kind: 'down' | 'move' | 'up', [x, y]: readonly [number, number], dx = 0, dy = 0) =>
  rig[kind](x * SIZE + dx, y * SIZE + dy);

function button(rig: Rig, testId: string): HTMLButtonElement {
  return rig.container.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)!;
}

/** Draw C too far right, press Done, press Guide me and let "Guiding to C." finish. */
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
  act(() => button(rig, 'explore-draw-done').click());
  const synth = useRealSpeech(rig);
  act(() => button(rig, 'explore-guide-me').click());
  rig.advance(3000);
  synth.heard = [];
  synth.cut = [];
  return synth;
}

function moveToC(rig: Rig): void {
  at(rig, 'down', [0.6, 0.3]);
  rig.advance(3000);
  at(rig, 'move', C);
}

const arrived = () => t('guide.arrived').replace('{label}', 'C');
const corner = (id: string) => `${id}. ${cornerCompass(triangle, id, null, false)}`;
/** Lines that name a corner: "C" or "C. Up to A ...". */
const about = (lines: string[], id: string) => lines.filter((l) => l === id || l.startsWith(`${id}. `));
const count = (lines: string[], text: string) => lines.filter((l) => l === text).length;

describe.each<Lang>(['en', 'hi', 'gu'])('arrival speech (%s)', (lang) => {
  beforeEach(() => {
    setupRigEnv();
    setLang(lang);
  });

  afterEach(() => {
    setLang('en');
    teardownRigEnv();
  });

  it('1. moving onto C: the arrival line is heard in full, then the corner sentence once', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      moveToC(rig);
      rig.advance(6000);
      expect(synth.cut).not.toContain(arrived());
      expect(synth.heard.slice(-2)).toEqual([arrived(), corner('C')]);
    });
  });

  it('2. touching down on C: same, even if the finger stays still', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      at(rig, 'down', C);
      rig.advance(6000);
      expect(synth.cut).toEqual([]);
      expect(synth.heard).toEqual([arrived(), corner('C')]);
    });
  });

  it.each(['move', 'touch-down'])('3. finger jitter at C cuts nothing and repeats nothing (%s)', async (how) => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      if (how === 'move') moveToC(rig);
      else at(rig, 'down', C);
      synth.cut = [];
      // 26 px is just outside the 22 px corner area, so this leaves C and comes back.
      for (let i = 0; i < 9; i++) {
        rig.advance(120);
        at(rig, 'move', C, i % 3, -(i % 4));
        rig.advance(120);
        at(rig, 'move', C, 0, -26);
        rig.advance(60);
        at(rig, 'move', C);
      }
      rig.advance(6000);
      expect(synth.cut).toEqual([]);
      expect(count(synth.heard, arrived())).toBe(1);
      expect(about(synth.heard, 'C')).toEqual([corner('C')]);
    });
  });

  it('4. lifting the finger right after arriving does not cut it off', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      moveToC(rig);
      synth.cut = [];
      rig.advance(100);
      at(rig, 'up', C);
      rig.advance(6000);
      expect(synth.cut).toEqual([]);
      expect(synth.heard.slice(-2)).toEqual([arrived(), corner('C')]);
    });
  });

  it('5. moving to another corner interrupts', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      moveToC(rig);
      rig.advance(500);
      at(rig, 'move', B);
      expect(synth.cut).toEqual(expect.arrayContaining([arrived(), corner('C')]));
      rig.advance(6000);
      expect(about(synth.heard, 'B')).toHaveLength(1);
      expect(synth.heard).not.toContain(arrived());
      at(rig, 'move', C);
      rig.advance(6000);
      expect(about(synth.heard, 'C')).toHaveLength(1);
    });
  });

  it('6. a line behaves the same as in normal exploring', async () => {
    const line = [(C[0] + B[0]) / 2, C[1]] as const;
    const restOnLine = (rig: Rig, synth: FakeSynth) => {
      synth.cut = [];
      rig.advance(500);
      at(rig, 'move', line);
      for (let i = 0; i < 80; i++) {
        rig.advance(100);
        at(rig, 'move', line, i % 2);
      }
      return { cut: synth.cut, named: count(synth.heard, lineName(triangle, 'BC')) };
    };
    let normal: unknown;
    await withExplore({ scene: triangle }, (rig) => {
      const synth = useRealSpeech(rig);
      at(rig, 'down', C);
      normal = restOnLine(rig, synth);
    });
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      at(rig, 'down', C);
      expect(restOnLine(rig, synth)).toEqual(normal);
      expect(normal).toEqual({ cut: [], named: 1 });
    });
  });

  it.each(['question', 'stop'])('7. Ask interrupts (%s)', async (said) => {
    await withExplore({ scene: triangle, askAnswer: 'An answer' }, async (rig) => {
      const synth = await guideToC(rig);
      moveToC(rig);
      rig.advance(500);
      rig.openAsk();
      rig.advance(50);
      expect(synth.cut).toContain(arrived());
      await rig.resolveListen(said);
      await rig.flush();
      rig.advance(6000);
      expect(synth.heard).not.toContain(arrived());
      expect(synth.heard).toContain('An answer');
    });
  });

  it('8. Back leaves at once and the next screen cuts in', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      moveToC(rig);
      rig.advance(500);
      const nextScreen = rig.speak as unknown as (text: string) => void;
      rig.onBack.mockImplementation(() => nextScreen('Next screen'));
      const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
      act(() => rig.container.querySelector<HTMLButtonElement>('.gt-explore__back')!.click());
      await popped;
      expect(rig.onBack).toHaveBeenCalledTimes(1);
      expect(synth.cut).toEqual(expect.arrayContaining([arrived(), corner('C')]));
      rig.advance(6000);
      expect(synth.heard).not.toContain(arrived());
      expect(synth.heard).not.toContain(corner('C'));
      expect(synth.heard.at(-1)).toBe('Next screen');
    });
  });

  it('9. "stop" while still guiding ends the guide, and C is then named as usual', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      at(rig, 'down', [0.6, 0.3]);
      rig.openAsk();
      await rig.resolveListen('stop');
      await rig.flush();
      rig.advance(500);
      at(rig, 'move', C);
      expect(synth.cut).toContain(t('guide.stopped'));
      rig.advance(6000);
      expect(synth.heard).not.toContain(arrived());
      expect(about(synth.heard, 'C')).toHaveLength(1);
    });
  });

  it('10. normal exploring is unchanged: a new corner cuts in, a lift goes quiet, a return repeats', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      const synth = useRealSpeech(rig);
      at(rig, 'down', C);
      rig.advance(500);
      at(rig, 'move', B);
      expect(synth.cut).toEqual([corner('C')]);
      rig.advance(500);
      at(rig, 'move', C);
      expect(about(synth.cut, 'B')).toHaveLength(1);
      rig.advance(100);
      at(rig, 'up', C);
      rig.advance(400);
      expect(about(synth.cut, 'C')).toHaveLength(2);
      expect(synth.heard).toEqual([]);
      expect(rig.speak.mock.calls.some((c) => (c[2] as { queue?: boolean } | undefined)?.queue)).toBe(false);
    });
  });

  it('11. a corner reached just before its touch area still waits its turn', async () => {
    const side = 1000;
    HTMLCanvasElement.prototype.getBoundingClientRect = () =>
      ({ x: 0, y: 0, left: 0, top: 0, right: side, bottom: side, width: side, height: side, toJSON: () => ({}) }) as DOMRect;
    await withExplore({ scene: triangle }, async (rig) => {
      const scale = (side - 48) / SIZE;
      const big = (rig2: Rig, kind: 'down' | 'move', [x, y]: readonly [number, number], dx = 0) =>
        at(rig2, kind, [x * scale, y * scale], dx);
      const synth = await guideToC(rig);
      big(rig, 'down', [0.6, 0.3]);
      rig.advance(3000);
      big(rig, 'move', C, 40);
      expect(synth.speaking).toBe(true);
      rig.advance(200);
      big(rig, 'move', C);
      rig.advance(6000);
      expect(synth.cut).not.toContain(arrived());
      expect(synth.heard.slice(-2)[0]).toBe(arrived());
      expect(about(synth.heard, 'C')).toHaveLength(1);
    });
  });

  it('12. once the arrival speech has ended, C is named again as usual', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      moveToC(rig);
      rig.advance(6000);
      at(rig, 'move', C, 0, -40);
      rig.advance(100);
      at(rig, 'move', C);
      rig.advance(100);
      at(rig, 'up', C);
      rig.advance(6000);
      expect(count(synth.heard, arrived())).toBe(1);
      expect(about(synth.cut, 'C')).toHaveLength(1);
    });
  });

  it.each(['move', 'touch-down'])('13. "You have felt every part." joins the queue and cuts nothing (%s)', async (how) => {
    await withExplore({ scene: triangle }, async (rig) => {
      const A = [0.25, 0.25] as const;
      // Every part except corner C.
      at(rig, 'down', A);
      const legs = [[A, B], [B, [0.33, 0.85]], [A, [0.25, 0.77]]] as const;
      for (const [a, b] of legs) {
        for (let i = 0; i <= 20; i++) {
          rig.advance(60);
          at(rig, 'move', [a[0] + ((b[0] - a[0]) * i) / 20, a[1] + ((b[1] - a[1]) * i) / 20]);
        }
      }
      at(rig, 'up', A);
      const synth = await guideToC(rig);
      if (how === 'move') moveToC(rig);
      else at(rig, 'down', C);
      synth.cut = [];
      rig.advance(600);
      at(rig, 'move', C, 0, -26);
      rig.advance(60);
      at(rig, 'move', C);
      rig.advance(8000);
      expect(synth.cut).toEqual([]);
      expect(synth.heard.slice(-3)).toEqual([arrived(), corner('C'), t('coverage.complete')]);
    });
  });

  /** A canvas big enough that the arrive radius reaches beyond the corner's 22 px area. */
  function useBigCanvas() {
    const side = 1000;
    HTMLCanvasElement.prototype.getBoundingClientRect = () =>
      ({ x: 0, y: 0, left: 0, top: 0, right: side, bottom: side, width: side, height: side, toJSON: () => ({}) }) as DOMRect;
    const scale = (side - 48) / SIZE;
    return (rig: Rig, kind: 'down' | 'move' | 'up', [x, y]: readonly [number, number], dx = 0, dy = 0) =>
      at(rig, kind, [x * scale, y * scale], dx, dy);
  }

  it('14. after arriving beside C, a later tap on C stops talking on lift', async () => {
    const big = useBigCanvas();
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      big(rig, 'down', [0.6, 0.3]);
      rig.advance(3000);
      // Below and left of C: inside the arrive radius, outside the corner, on no line.
      big(rig, 'move', C, -28, 28);
      rig.advance(200);
      big(rig, 'up', C, -28, 28);
      rig.advance(6000);
      expect(synth.heard).toContain(arrived());
      expect(about(synth.heard, 'C')).toEqual([]);
      synth.cut = [];
      big(rig, 'down', C);
      rig.advance(100);
      big(rig, 'up', C);
      rig.advance(6000);
      expect(about(synth.cut, 'C')).toHaveLength(1);
      expect(about(synth.heard, 'C')).toEqual([]);
    });
  });

  it('15. a scene change ends the arrival, so C then cuts in as usual', async () => {
    const big = useBigCanvas();
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      big(rig, 'down', [0.6, 0.3]);
      rig.advance(3000);
      big(rig, 'move', C, -28, 28);
      expect(synth.speaking).toBe(true);
      await rig.rerender({ ...triangle, title: 'Another triangle' });
      rig.advance(100);
      big(rig, 'move', C);
      expect(synth.cut).toContain(arrived());
      expect(rig.speak.mock.calls.some((c) => (c[2] as { queue?: boolean } | undefined)?.queue)).toBe(false);
    });
  });

  it.each([
    ['left, onto the y axis', -26, 0],
    ['down, onto the x axis', 0, 26],
  ])('16. moving off C %s does not cut "Arrived at C."', async (_where, dx, dy) => {
    const scene = { ...triangle, axes: { x_axis_y: C[1], y_axis_x: C[0] } } as DiagramScene;
    await withExplore({ scene }, async (rig) => {
      const synth = await guideToC(rig);
      moveToC(rig);
      synth.cut = [];
      rig.advance(700);
      at(rig, 'move', C, dx, dy);
      rig.advance(200);
      at(rig, 'move', C);
      rig.advance(9000);
      expect(synth.cut).toEqual([]);
      expect(count(synth.heard, arrived())).toBe(1);
      expect(about(synth.heard, 'C')).toHaveLength(1);
    });
  });

  const FAR = [0.6, 0.3] as const;
  const queued = (rig: Rig) => rig.speak.mock.calls.some((c) => (c[2] as { queue?: boolean } | undefined)?.queue);

  it('17. a skipped axis name does not count as spoken', async () => {
    const scene = { ...triangle, axes: { x_axis_y: C[1], y_axis_x: C[0] } } as DiagramScene;
    await withExplore({ scene }, async (rig) => {
      await guideToC(rig);
      moveToC(rig);
      rig.advance(2000);
      rig.clearCalls();
      at(rig, 'move', C, -26, 0); // skipped: the arrival is still being said
      rig.advance(100);
      at(rig, 'move', C);
      expect(rig.spoken().join(' ')).not.toContain(t('explore.yAxis'));
      rig.advance(1100); // the sentences have ended, less than 2 s after the skip
      at(rig, 'move', C, 26, 0);
      expect(rig.spoken().join(' ')).toContain(t('explore.yAxis'));
    });
  });

  it('18. a new touch by a second finger ends the arrival', async () => {
    const big = useBigCanvas();
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      big(rig, 'down', FAR);
      rig.advance(3000);
      big(rig, 'move', C, -28, 28);
      expect(rig.spoken()).toContain(arrived());
      rig.down(900, 100, 2);
      rig.advance(100);
      rig.up(900, 100, 2);
      big(rig, 'move', C);
      expect(synth.cut).toContain(arrived());
      expect(queued(rig)).toBe(false);
    });
  });

  it('19. lifting the arriving finger while another stays down ends the arrival', async () => {
    useBigCanvas();
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      const scale = 952 / SIZE;
      const first = [FAR[0] * SIZE * scale, FAR[1] * SIZE * scale] as const;
      const beside = [C[0] * SIZE * scale - 28, C[1] * SIZE * scale + 28] as const;
      rig.down(first[0], first[1], 1);
      rig.down(first[0] + 40, first[1], 2); // the guide now follows finger 2
      rig.move(first[0] + 100, first[1], 2); // drifting cancels the two-finger long-press (Ask)
      rig.advance(3000);
      rig.move(beside[0], beside[1], 2);
      expect(rig.spoken()).toContain(arrived());
      rig.advance(100);
      rig.up(beside[0], beside[1], 2); // finger 1 is promoted
      rig.advance(100);
      rig.move(C[0] * SIZE * scale, C[1] * SIZE * scale, 1);
      expect(synth.cut).toContain(arrived());
      expect(queued(rig)).toBe(false);
    });
  });

  it('20. a brief second-finger touch while the first rests on C cuts and repeats nothing', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const synth = await guideToC(rig);
      moveToC(rig);
      synth.cut = [];
      rig.advance(300);
      rig.down(300, 40, 2);
      rig.advance(100);
      rig.up(300, 40, 2);
      rig.advance(6000);
      expect(synth.cut).toEqual([]);
      expect(count(synth.heard, arrived())).toBe(1);
      expect(about(synth.heard, 'C')).toEqual([corner('C')]);
    });
  });
});
