// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WakeIntro } from '../src/components/start/WakeIntro';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { createIntroController, introPlan } from '../src/flow/intro';
import { setLang, type Lang } from '../src/i18n';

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

  it('does not stall captions when the device has no voice for Hindi or Gujarati', () => {
    for (const lang of ['hi', 'gu'] as const satisfies readonly Lang[]) {
      setLang(lang);
      const beats: number[] = [];
      const onDone = vi.fn();
      const drivers = {
        speech: {
          canSpeak: true,
          reportsStart: true,
          hasVoiceFor: () => false,
          speak: vi.fn(),
          stopSpeaking: vi.fn(),
        },
        haptics: { vibrate: vi.fn(), stop: vi.fn(), supported: true },
      } as unknown as Drivers;
      const controller = createIntroController({
        drivers,
        motion: { animate: () => ({ cancel: () => {} }) },
        plan: introPlan({ spooky: false, reducedMotion: true, lang }),
        lang,
        greetingHeard: true,
        resolveTarget: () => null,
        onBeat: (i) => beats.push(i),
        onDone,
      });

      controller.start();
      // Beat 0 (1200) + Beats 1..3 (1600 each) = 6000 ms; should finish without 3s+10s stalls.
      vi.advanceTimersByTime(6000);
      expect(beats).toEqual([0, 1, 2, 3]);
      expect(onDone).toHaveBeenCalledTimes(1);
    }
    setLang('en');
  });

  it('stops vibrating when switching apps (visibilitychange hidden) during WakeIntro', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    const vibrate = vi.fn(() => true);
    const stop = vi.fn();
    const onDone = vi.fn();
    const drivers: Drivers = {
      haptics: { vibrate, stop, supported: true, lastResult: null },
      audio: {
        unlock: vi.fn(),
        setTone: vi.fn(),
        beep: vi.fn(),
        playEarcon: vi.fn(),
        playTheme: vi.fn(),
        stopTheme: vi.fn(),
        state: 'running',
      },
      speech: {
        canSpeak: true,
        reportsStart: true,
        speak: (_t, _l, opts) => opts?.onStart?.(),
        stopSpeaking: vi.fn(),
        canListen: false,
        listen: vi.fn(),
      },
      diagramStore: new MemoryDiagramStore(),
    };

    try {
      await act(async () => {
        root.render(
          createElement(WakeIntro, {
            drivers,
            greetingHeard: true,
            onDone,
          }),
        );
      });

      // Advance into beat 1 (nerves) where vibrations start
      act(() => {
        vi.advanceTimersByTime(1200);
      });
      const vibBeforeHide = vibrate.mock.calls.length;
      expect(vibBeforeHide).toBeGreaterThan(0);

      const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(stop).toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(vibrate.mock.calls.length).toBe(vibBeforeHide);
      hiddenSpy.mockRestore();
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
});
