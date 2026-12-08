/**
 * Plays a Sound Sketch timeline (core/sketch.ts) through the audio driver: `setGuideTone` for the
 * panned sweep tone, `playClick` for corners and bar tops. The summary is handed back to the
 * caller (it speaks it), so this file needs no i18n or speech.
 *
 * `stop()` is safe to call at any time and more than once: it clears every pending timer and
 * turns the tone off, so nothing (no tone, click or summary) can happen after it.
 */
import { SKETCH, type SketchEvent } from '../core/sketch';
import type { AudioDriver } from './audio';

export interface SketchPlayback {
  stop(): void;
}

export function playSketch(
  events: readonly SketchEvent[],
  audio: Pick<AudioDriver, 'setGuideTone' | 'playClick'>,
  onSummary: () => void,
): SketchPlayback {
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  let stopped = false;

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    for (const id of timers) clearTimeout(id);
    timers.length = 0;
    try {
      audio.setGuideTone?.(null);
    } catch {
      // audio is best-effort
    }
  };

  const run = (e: SketchEvent): void => {
    if (stopped) return;
    try {
      if (e.kind === 'tone') audio.setGuideTone?.(e.hz, e.pan);
      else if (e.kind === 'silence') audio.setGuideTone?.(null);
      else if (e.kind === 'click') audio.playClick?.(SKETCH.clickHz, e.pan, SKETCH.clickGain);
    } catch {
      // audio is best-effort
    }
    if (e.kind === 'summary') {
      stopped = true;
      timers.length = 0;
      onSummary();
    }
  };

  for (const e of events) {
    timers.push(setTimeout(() => run(e), e.t));
  }
  return { stop };
}
