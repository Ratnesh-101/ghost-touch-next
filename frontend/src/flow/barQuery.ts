/**
 * Spoken wording for offline bar-chart answers (core/barQuery.ts) in en / hi / gu.
 * With Guide on and one bar as the answer, the usual "Guide me" offer is added, as Ask does.
 */

import type { BarAnswer, NamedBar } from '../core/barQuery';
import type { GuideTarget } from '../guide';
import { t, tf } from '../i18n';

export interface BarAnswerSpeech {
  readonly speech: string;
  readonly earcon: 'success' | 'error';
  readonly offerTarget?: GuideTarget;
}

/** Up to two decimals, no trailing zeros: 32 -> "32", 7.5 -> "7.5", 1/3 -> "0.33". */
export function formatBarValue(n: number): string {
  return String(Number(n.toFixed(2)));
}

function nameOf(b: NamedBar): string {
  return b.name ?? tf('bars.unnamed', { n: String(b.index) });
}

function namesOf(list: readonly NamedBar[]): string {
  return list.map(nameOf).join(', ');
}

export function barAnswerSpeech(answer: BarAnswer, isGuideActive: boolean): BarAnswerSpeech {
  switch (answer.kind) {
    case 'noBars':
      return { speech: t('bars.none'), earcon: 'error' };
    case 'noValues':
      return { speech: t('bars.noValues'), earcon: 'error' };
    case 'extreme': {
      const value = formatBarValue(answer.value);
      const single = answer.winners.length === 1 ? answer.winners[0] : undefined;
      const main = single
        ? tf(`bars.${answer.ask}.one`, { name: nameOf(single), value })
        : tf(`bars.${answer.ask}.tie`, { names: namesOf(answer.winners), value });
      const parts = [main];
      if (answer.missing.length > 0) parts.push(tf('bars.notCounted', { names: namesOf(answer.missing) }));
      if (single && isGuideActive) {
        parts.push(t('ask.guideOffer'));
        return { speech: parts.join(' '), earcon: 'success', offerTarget: { kind: 'element', elementId: single.id } };
      }
      return { speech: parts.join(' '), earcon: 'success' };
    }
    case 'total': {
      const value = formatBarValue(answer.value);
      if (answer.missing.length > 0) {
        return {
          speech: tf('bars.totalPartial', { names: namesOf(answer.missing), n: String(answer.counted), value }),
          earcon: 'success',
        };
      }
      return { speech: tf('bars.total', { value, n: String(answer.counted) }), earcon: 'success' };
    }
    case 'diff': {
      const { a, b } = answer;
      if (formatBarValue(answer.diff) === '0') {
        return {
          speech: tf('bars.diff.equal', { a: nameOf(a), b: nameOf(b), value: formatBarValue(a.value) }),
          earcon: 'success',
        };
      }
      const [big, small] = a.value > b.value ? [a, b] : [b, a];
      return {
        speech: tf('bars.diff.more', {
          big: nameOf(big),
          bigValue: formatBarValue(big.value),
          small: nameOf(small),
          smallValue: formatBarValue(small.value),
          diff: formatBarValue(answer.diff),
        }),
        earcon: 'success',
      };
    }
    case 'unknownName':
      return {
        speech: tf('bars.unknownName', { name: answer.names.join(', '), names: namesOf(answer.known) }),
        earcon: 'error',
      };
    case 'missingValue':
      return { speech: tf('bars.diffMissing', { names: namesOf(answer.missing) }), earcon: 'error' };
  }
}
