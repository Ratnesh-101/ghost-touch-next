/**
 * Draw It Back: pure flow glue between core grading and i18n/voice commands.
 * No React and no browser APIs.
 */
import { drawBackLines, type DrawBackLine, type DrawBackVerdict } from '../core/drawBack';
import { SUPPORTED_LANGS, t, tables, tf } from '../i18n';
import { joinAnnouncements } from './explore';

function format(line: DrawBackLine): string {
  const params: Record<string, string> = { ...line.params };
  if (params.dir) {
    params.dir = t(`drawBack.dir.${params.dir}`);
  }
  return tf(line.key, params);
}

/** Format a DrawBackVerdict into a single spoken announcement using active language i18n. */
export function drawBackSpeech(v: DrawBackVerdict): string {
  return joinAnnouncements(drawBackLines(v).map(format));
}

/**
 * The result as the panel shows it: the verdict first, then what was right, then what was wrong.
 * Only what the grader returned; anything not graded keeps its own wording ("Not sure...").
 */
export function drawBackResultLines(v: DrawBackVerdict): string[] {
  if (v.status !== 'graded') return drawBackLines(v).map(format);
  const n = v.errors.length;
  const verdict = t(n === 0 ? 'drawBack.wellDone' : n === 1 ? 'drawBack.fixOne' : 'drawBack.fixMany');
  // The verdict already says "No big errors".
  return [verdict, ...drawBackLines(v).filter((l) => l.key !== 'drawBack.noBigErrors').map(format)];
}

/** The misplaced-corner sentence, or '' when the verdict has none. */
export function drawBackMistake(v: DrawBackVerdict): string {
  return drawBackLines(v)
    .filter((l) => l.key.startsWith('drawBack.misplaced'))
    .map(format)
    .join(' ');
}

/** Return all voice command phrases for a Draw It Back phrase key across all supported languages. */
export function drawBackPhrases(
  key:
    | 'drawBack.phrases'
    | 'drawBack.requestPhrases'
    | 'drawBack.donePhrases'
    | 'drawBack.cancelPhrases'
    | 'drawBack.done'
    | 'drawBack.cancel',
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
