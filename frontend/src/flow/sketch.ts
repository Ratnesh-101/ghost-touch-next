/**
 * Sound Sketch ("Hear the shape"): pure glue between the core timeline and i18n / voice commands.
 * No React and no browser APIs.
 */
import type { SketchSummary } from '../core/sketch';
import { SUPPORTED_LANGS, t, tables, tf } from '../i18n';

/** The spoken count after the sweep, reusing the existing overview and landmark wording. */
export function sketchSummaryText(summary: SketchSummary): string {
  const n = summary.n;
  const count = String(n);
  switch (summary.kind) {
    case 'corners':
      return tf(n === 1 ? 'overview.geometry.corners_one' : 'overview.geometry.corners_other', { count });
    case 'bars':
      return tf(n === 1 ? 'overview.bars.count_one' : 'overview.bars.count_other', { count });
    case 'curves':
      return tf(n === 1 ? 'overview.function.curves_one' : 'overview.function.curves_other', { count });
    case 'peaks':
      if (n === 0) return t('landmark.none.peak');
      return n === 1 ? t('landmark.count.peak.one') : tf('landmark.count.peak.many', { n: count });
  }
}

/** Every "hear the shape" phrase across the supported languages (as written in i18n). */
export function sketchPhrases(): string[] {
  const out: string[] = [];
  for (const lang of SUPPORTED_LANGS) {
    const raw = tables[lang]?.['sketch.phrases'];
    if (!raw) continue;
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed) out.push(trimmed);
    }
  }
  return out;
}
