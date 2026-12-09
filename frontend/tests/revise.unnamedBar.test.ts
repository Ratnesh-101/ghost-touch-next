import { expect, it } from 'vitest';
import { describeCorrectAnswer } from '../src/flow/revise';
import type { ReviseQuestion } from '../src/core/revise';
import type { DiagramScene } from '../src/core/scene';

it('an unlabelled bar is never named by its internal id', () => {
  const scene = {
    kind: 'bar_chart', title: 't', points: [], segments: [], polylines: [],
    bars: [{ id: 'b2', label: '', value: 7, x0: 0.4, x1: 0.6, y_top: 0.1, y_base: 0.9 }],
  } as unknown as DiagramScene;
  const q = { promptKey: 'revise.prompt.tallestBar', target: { kind: 'bar', barId: 'b2' } } as unknown as ReviseQuestion;
  expect(describeCorrectAnswer(q, scene)).not.toContain('b2');
});
