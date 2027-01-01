import { describe, expect, it, vi } from 'vitest';
import { WebAudioDriver, type AudioContextLike } from '../src/drivers/audio';

describe('intro music', () => {
  it('plays quietly and fades when stopped', () => {
    const gains: { targets: number[] }[] = [];
    const starts: number[] = [];
    const param = (log: number[] = []) => ({ value: 0, setTargetAtTime: (v: number) => void log.push(v), cancelScheduledValues: () => {} });
    const ctx = {
      currentTime: 0, state: 'running', destination: {}, resume: async () => {},
      createOscillator: () => ({ type: 'sine', frequency: param(), connect: () => {}, disconnect: () => {}, start: (t: number) => starts.push(t), stop: vi.fn(), onended: null }),
      createGain: () => { const targets: number[] = []; gains.push({ targets }); return { gain: param(targets), connect: () => {}, disconnect: () => {} }; },
    } as unknown as AudioContextLike;
    const driver = new WebAudioDriver(() => ctx);
    driver.unlock();
    const before = gains.length;
    driver.playTheme();
    const notes = gains.slice(before + 1);
    expect(notes.length).toBeGreaterThan(5);
    expect(Math.max(...notes.flatMap((g) => g.targets))).toBeLessThan(0.05);
    driver.stopTheme();
    expect(gains[before]!.targets.at(-1)).toBe(0);
  });
});
