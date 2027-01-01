import { describe, expect, it, vi } from 'vitest';
import { WebAudioDriver, type AudioContextLike } from '../src/drivers/audio';

describe('intro music', () => {
  it('plays quietly and fades when stopped', () => {
    const gains: { targets: number[] }[] = [];
    const starts: number[] = [];
    const param = (log: number[] = []) => ({
      value: 0,
      setTargetAtTime: (v: number) => void log.push(v),
      cancelScheduledValues: () => {},
    });
    const ctx = {
      currentTime: 0,
      state: 'running',
      destination: {},
      resume: async () => {},
      createOscillator: () => ({
        type: 'sine',
        frequency: param(),
        connect: () => {},
        disconnect: () => {},
        start: (t: number) => starts.push(t),
        stop: vi.fn(),
        onended: null,
      }),
      createGain: () => {
        const targets: number[] = [];
        gains.push({ targets });
        return { gain: param(targets), connect: () => {}, disconnect: () => {} };
      },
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

  it('stopTheme stops all theme oscillators and disconnects theme nodes so no tail plays later', () => {
    const oscs: Array<{ stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
    const gainNodes: Array<{ disconnect: ReturnType<typeof vi.fn> }> = [];
    const param = () => ({ value: 0, setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
    const ctx = {
      currentTime: 2.5,
      state: 'running',
      destination: {},
      resume: async () => {},
      createOscillator: () => {
        const o = {
          type: 'sine',
          frequency: param(),
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
          onended: null,
        };
        oscs.push(o);
        return o;
      },
      createGain: () => {
        const g = { gain: param(), connect: vi.fn(), disconnect: vi.fn() };
        gainNodes.push(g);
        return g;
      },
    } as unknown as AudioContextLike;

    const driver = new WebAudioDriver(() => ctx);
    driver.unlock();
    const oscsBefore = oscs.length;
    const gainsBefore = gainNodes.length;

    driver.playTheme();
    const themeOscs = oscs.slice(oscsBefore);
    const themeGains = gainNodes.slice(gainsBefore);
    expect(themeOscs.length).toBeGreaterThan(5);

    for (const o of themeOscs) o.stop.mockClear();
    driver.stopTheme();

    for (const o of themeOscs) {
      expect(o.stop).toHaveBeenCalledWith(2.5);
      expect(o.disconnect).toHaveBeenCalled();
    }
    for (const g of themeGains) {
      expect(g.disconnect).toHaveBeenCalled();
    }
    // Theremin oscillator and gain must stay intact.
    expect(oscs[0]!.stop).not.toHaveBeenCalled();
    expect(oscs[0]!.disconnect).not.toHaveBeenCalled();
    expect(gainNodes[0]!.disconnect).not.toHaveBeenCalled();
  });
});
