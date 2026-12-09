import { expect, it } from 'vitest';
import { findVoiceForLang } from '../src/drivers/speech';

const v = (name: string, localService = true) => ({ name, lang: 'en-IN', localService });

it('prefers an enhanced on-device voice over a compact one', () => {
  const r = findVoiceForLang([v('Rishi (compact)'), v('Rishi'), v('Isha (Premium)')], 'en-IN');
  expect(r.voice?.name).toBe('Isha (Premium)');
});

it('keeps the platform order when no voice stands out, and does not prefer a network voice', () => {
  expect(findVoiceForLang([v('A'), v('B')], 'en-IN').voice?.name).toBe('A');
  expect(findVoiceForLang([v('Local'), v('Cloud Natural', false)], 'en-IN').voice?.name).toBe('Local');
});
