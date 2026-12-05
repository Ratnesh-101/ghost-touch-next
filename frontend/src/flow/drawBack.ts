/**
 * Draw It Back: pure flow glue between core grading and i18n/voice commands.
 * No React and no browser APIs.
 */
import { drawBackLines, type DrawBackVerdict } from '../core/drawBack';
import { SUPPORTED_LANGS, t, tables, tf } from '../i18n';
import { joinAnnouncements } from './explore';

/** Format a DrawBackVerdict into a single spoken announcement using active language i18n. */
export function drawBackSpeech(v: DrawBackVerdict): string {
  const lines = drawBackLines(v).map((line) => {
    const params: Record<string, string> = { ...line.params };
    if (params.dir) {
      params.dir = t(`drawBack.dir.${params.dir}`);
    }
    return tf(line.key, params);
  });
  return joinAnnouncements(lines);
}

/** Return all voice command phrases for a Draw It Back phrase key across all supported languages. */
export function drawBackPhrases(
  key: 'drawBack.phrases' | 'drawBack.donePhrases' | 'drawBack.cancelPhrases',
): string[] {
  const out: string[] = [];
  for (const lang of SUPPORTED_LANGS) {
    const raw = tables[lang]?.[key];
    if (!raw) continue;
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed) out.push(trimmed);
    }
  }
  return out;
}
