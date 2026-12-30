import { describe, expect, it } from 'vitest';
import { WebAudioDriver, type AudioContextLike } from '../src/drivers/audio';

type Ev = { at: number; target: number };

/** A gain or frequency that behaves like the browser: cancelling drops everything scheduled from `t` on. */
function param() {
  const events: Ev[] = [];
  return {
    value: 0,
    events,
    setTargetAtTime(target: number, at: number) { events.push({ at, target }); },
    cancelScheduledValues(t: number) {
      for (let i = events.length - 1; i >= 0; i--) if (events[i]!.at >= t) events.splice(i, 1);
    },
    /** The level it ends up at, or null if nothing is left scheduled. */
    final(): number | null { return [...events].sort((a, b) => a.at - b.at).at(-1)?.target ?? null; },
  };
}

function rig() {
  const gains: ReturnType<typeof param>[] = [];
  const clock = { t: 0 };
  const ctx = {
    get currentTime() { return clock.t; },
    state: 'running',
    destination: {},
    resume: async () => {},
    createOscillator: () => ({ type: 'sine', frequency: param(), connect: () => {}, disconnect: () => {}, start: () => {}, stop: () => {}, onended: null }),
    createGain: () => { const gain = param(); gains.push(gain); return { gain, connect: () => {}, disconnect: () => {} }; },
  } as unknown as AudioContextLike;
  const driver = new WebAudioDriver(() => ctx);
  driver.unlock();
  return { driver, gains, clock };
}

describe('a tone switched off just before an earcon stays off', () => {
  it('the guide tone, on arriving at a corner', () => {
    const r = rig();
    const before = r.gains.length;
    r.driver.setGuideTone(400, 0);
    const guide = r.gains[before]!;
    r.clock.t = 2;
    r.driver.setGuideTone(null);
    r.driver.playEarcon('success');
    expect(guide.final()).toBe(0);
  });

  it('the height tone', () => {
    const r = rig();
    r.driver.setTone(320);
    const theremin = r.gains[0]!;
    r.clock.t = 2;
    r.driver.setTone(null);
    r.driver.playEarcon('success');
    expect(theremin.final()).toBe(0);
  });

  it('a tone that is still wanted comes back after the earcon', () => {
    const r = rig();
    r.driver.setTone(320);
    r.clock.t = 2;
    r.driver.playEarcon('success');
    expect(r.gains[0]!.final()).toBeGreaterThan(0);
  });
});
