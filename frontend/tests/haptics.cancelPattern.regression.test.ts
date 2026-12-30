import { describe, it, expect, vi } from 'vitest';
import { WebHapticDriver } from '../src/drivers/haptics';

// Regression: when the host rejects a cancel pattern ([] or [0]), the driver
// must not retry with fallbackPulse (which would buzz for 100 ms).
describe('WebHapticDriver cancel patterns never buzz as a fallback', () => {
  it('does not retry an empty cancel pattern', () => {
    const vibrate = vi.fn().mockReturnValue(false);
    const driver = new WebHapticDriver({ vibrate });
    expect(driver.vibrate([])).toBe(false);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith([]);
  });

  it('does not retry a [0] cancel pattern', () => {
    const vibrate = vi.fn().mockReturnValue(false);
    const driver = new WebHapticDriver({ vibrate });
    expect(driver.vibrate([0])).toBe(false);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).not.toHaveBeenCalledWith(100);
  });

  it('still retries a real pattern with an on entry', () => {
    const vibrate = vi.fn((p: number | number[]) => !Array.isArray(p));
    const driver = new WebHapticDriver({ vibrate });
    expect(driver.vibrate([0, 50, 30])).toBe(true);
    expect(vibrate).toHaveBeenLastCalledWith(100);
  });
});
