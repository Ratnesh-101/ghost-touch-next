import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Drivers } from '../src/drivers';
import { createIntroController, introPlan } from '../src/flow/intro';

type Opts = { onStart?: () => void; onEnd?: () => void };

function rig(reportsStart: boolean) {
  const spoken: { text: string; options?: Opts }[] = [];
  const beats: number[] = [];
  const drivers = {
    speech: {
      canSpeak: true,
      reportsStart,
      speak: (text: string, _lang?: string, options?: Opts) => spoken.push({ text, options }),
      stopSpeaking: vi.fn(),
    },
    haptics: { vibrate: vi.fn(), stop: vi.fn(), supported: true },
  } as unknown as Drivers;
  const controller = createIntroController({
    drivers,
    motion: { animate: () => ({ cancel: () => {} }) },
    plan: introPlan({ spooky: false, reducedMotion: true, lang: 'en' }),
    lang: 'en',
    greetingHeard: true,
    resolveTarget: () => null,
    onBeat: (i) => beats.push(i),
    onDone: vi.fn(),
  });
  return { controller, spoken, beats, drivers };
}

describe('intro captions wait for the voice', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows a captioned beat only when its speech starts', () => {
    const r = rig(true);
    r.controller.start();
    vi.advanceTimersByTime(1200);
    expect(r.spoken).toHaveLength(1);
    expect(r.beats).toEqual([0]);
    vi.advanceTimersByTime(1500);
    expect(r.beats).toEqual([0]);
    r.spoken[0]!.options!.onStart!();
    expect(r.beats).toEqual([0, 1]);
  });

  it('shows it anyway if the voice never starts, and only once', () => {
    const r = rig(true);
    r.controller.start();
    vi.advanceTimersByTime(1200 + 3000);
    expect(r.beats).toEqual([0, 1]);
    r.spoken[0]!.options!.onStart!();
    expect(r.beats).toEqual([0, 1]);
  });

  it('does not wait with a speech driver that cannot report the start', () => {
    const r = rig(false);
    r.controller.start();
    vi.advanceTimersByTime(1200);
    expect(r.beats).toEqual([0, 1]);
  });

  it('a skip while waiting shows nothing more', () => {
    const r = rig(true);
    r.controller.start();
    vi.advanceTimersByTime(1200);
    r.controller.skip();
    r.spoken[0]!.options!.onStart!();
    vi.advanceTimersByTime(5000);
    expect(r.beats).toEqual([0]);
  });
});
