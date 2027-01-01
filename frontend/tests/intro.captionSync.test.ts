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
      // Captions appear without waiting 3s for CAPTION_WAIT_MS even when hasVoiceFor is false.
      vi.advanceTimersByTime(1200);
      expect(beats).toEqual([0, 1]);
      // Speech cap keeps beat 1 on screen past 1600 ms so the missing-voice notice is not cut off.
      vi.advanceTimersByTime(1600);
      expect(beats).toEqual([0, 1]);
      expect(onDone).not.toHaveBeenCalled();
      // Finishing all speech caps completes all 4 beats.
      vi.advanceTimersByTime(40_000);
      expect(beats).toEqual([0, 1, 2, 3]);
      expect(onDone).toHaveBeenCalledTimes(1);
    }
    setLang('en');
  });

  it('does not cut off missing-voice notice or captions when speech ends via onEnd with hasVoiceFor false', () => {
    setLang('hi');
    const beats: number[] = [];
    const spoken: Array<{ text: string; opts?: Opts }> = [];
    const onDone = vi.fn();
    const drivers = {
      speech: {
        canSpeak: true,
        reportsStart: true,
        hasVoiceFor: () => false,
        speak: (text: string, _lang?: string, opts?: Opts) => spoken.push({ text, opts }),
        stopSpeaking: vi.fn(),
      },
      haptics: { vibrate: vi.fn(), stop: vi.fn(), supported: true },
    } as unknown as Drivers;
    const controller = createIntroController({
      drivers,
      motion: { animate: () => ({ cancel: () => {} }) },
      plan: introPlan({ spooky: false, reducedMotion: true, lang: 'hi' }),
      lang: 'hi',
      greetingHeard: true,
      resolveTarget: () => null,
      onBeat: (i) => beats.push(i),
      onDone,
    });

    controller.start();
    vi.advanceTimersByTime(1200);
    expect(beats).toEqual([0, 1]);
    expect(spoken).toHaveLength(1);

    // At 3000ms (past 1600ms minMs), beat 1 is still waiting for the notice+caption to finish.
    vi.advanceTimersByTime(3000);
    expect(beats).toEqual([0, 1]);
    expect(spoken).toHaveLength(1);

    // When the fallback voice reports onEnd, it advances immediately.
    spoken[0]!.opts!.onEnd!();
    expect(beats).toEqual([0, 1, 2]);
    expect(spoken).toHaveLength(2);
    setLang('en');
  });

  it('stops vibrating when switching apps (visibilitychange hidden) during WakeIntro', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    const vibrate = vi.fn(() => true);
    const stop = vi.fn();
    const stopSpeaking = vi.fn();
    const playTheme = vi.fn();
    const stopTheme = vi.fn();
    const speak = vi.fn((_t: string, _l?: string, opts?: Opts) => {
      opts?.onStart?.();
      setTimeout(() => opts?.onEnd?.(), 500);
    });
    const onDone = vi.fn();
    const drivers: Drivers = {
      haptics: { vibrate, stop, supported: true, lastResult: null },
      audio: {
        unlock: vi.fn(),
        setTone: vi.fn(),
        beep: vi.fn(),
        playEarcon: vi.fn(),
        playTheme,
        stopTheme,
        state: 'running',
      },
      speech: {
        canSpeak: true,
        reportsStart: true,
        speak,
        stopSpeaking,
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

      let hidden = true;
      const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(stop).toHaveBeenCalled();
      expect(stopTheme).toHaveBeenCalled();
      expect(stopSpeaking).toHaveBeenCalled();
      expect(onDone).not.toHaveBeenCalled();

      const speakCountAtHide = speak.mock.calls.length;
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(vibrate.mock.calls.length).toBe(vibBeforeHide);
      expect(speak.mock.calls.length).toBe(speakCountAtHide);
      expect(onDone).not.toHaveBeenCalled();

      // Returning visible resumes the intro and finishes via onDone
      hidden = false;
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(playTheme).toHaveBeenCalledTimes(2);
      expect(speak.mock.calls.length).toBeGreaterThan(speakCountAtHide);

      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(onDone).toHaveBeenCalledTimes(1);
      hiddenSpy.mockRestore();
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
});
