/**
 * Pure flow helpers for the Revise from memory screen.
 *
 * No React, DOM, or browser APIs. Reuses `core/revise.ts`, `core/highlight.ts`,
 * `core/speakable.ts`, and `flow/commands.ts` (`getCoarsePosition`).
 */

import type { NormPoint } from '../core/geometry';
import type { Effect } from '../core/hapticEngine';
import type { Highlight } from '../core/highlight';
import type { Target } from '../core/hitTest';
import {
  MIN_BOX,
  grade,
  makeQuestions,
  sanitizeReviseState,
  type QuizDiagram,
  type ReviseQuestion,
  type ReviseState,
  type TouchedTarget,
} from '../core/revise';
import type { DiagramScene } from '../core/scene';
import { speakableName } from '../core/speakable';
import { t, tf } from '../i18n';
import { getCoarsePosition } from './commands';

/**
 * Convert a `hitTest` Target + normalized finger coordinate into a `TouchedTarget`
 * suitable for `grade()`. Returns `null` when nothing on the diagram was felt (`none`).
 */
export function toTouchedTarget(target: Target, norm: NormPoint): TouchedTarget | null {
  switch (target.kind) {
    case 'vertex':
      return { kind: 'vertex', id: target.id };
    case 'bar':
      return { kind: 'bar', id: target.id };
    case 'line':
      return {
        kind: 'line',
        id: target.id,
        elementKind: target.elementKind,
        x: norm.x,
        y: norm.y,
      };
    case 'none':
      return null;
  }
}

/**
 * Strip `speak` and `speakKey` effects while keeping all vibration and tone effects,
 * so dragging on the blank-labelled canvas gives usual haptics without leaking answers.
 */
export function nonSpeechEffects(effects: readonly Effect[]): Effect[] {
  return effects.filter((e) => e.kind !== 'speak' && e.kind !== 'speakKey');
}

/** True when `question` is a memory multiple-choice question with valid choices. */
export function isChoiceQuestion(question: ReviseQuestion | null | undefined): boolean {
  return (
    question?.mode === 'choice' &&
    Array.isArray(question.choices) &&
    question.choices.length >= 2
  );
}

/** Localized question prompt text for a `ReviseQuestion`. */
export function questionPromptText(question: ReviseQuestion): string {
  return tf(question.promptKey, question.params);
}

/**
 * Deterministic practice ordering over all quizzable diagrams when nothing is due.
 * Mirrors `listDue` priority: unreviewed first, lower box, earlier dueAt, older createdAt, id.
 */
export function listPracticeDiagrams<T extends QuizDiagram>(
  diagrams: readonly T[],
  state: unknown,
): T[] {
  const clean = sanitizeReviseState(state);
  const seen = new Set<string>();
  const items: Array<{
    diagram: T;
    unreviewed: number;
    box: number;
    dueAt: number;
    createdAt: number;
  }> = [];

  for (const diagram of diagrams) {
    if (!diagram || typeof diagram.id !== 'string' || diagram.id.trim() === '') continue;
    if (seen.has(diagram.id)) continue;
    seen.add(diagram.id);
    if (makeQuestions(diagram.scene).length === 0) continue;

    const progress = Object.prototype.hasOwnProperty.call(clean.boxes, diagram.id)
      ? clean.boxes[diagram.id]
      : undefined;
    items.push({
      diagram,
      unreviewed: progress === undefined ? 0 : 1,
      box: progress?.box ?? MIN_BOX,
      dueAt: progress?.dueAt ?? -Infinity,
      createdAt:
        typeof diagram.createdAt === 'number' && Number.isFinite(diagram.createdAt)
          ? diagram.createdAt
          : 0,
    });
  }

  items.sort(
    (a, b) =>
      a.unreviewed - b.unreviewed ||
      a.box - b.box ||
      a.dueAt - b.dueAt ||
      a.createdAt - b.createdAt ||
      (a.diagram.id < b.diagram.id ? -1 : a.diagram.id > b.diagram.id ? 1 : 0),
  );
  return items.map((item) => item.diagram);
}

/**
 * Pick one deterministic question for `diagram`, rotating across questions as box/round increases.
 */
export function pickQuestionForDiagram(
  diagram: QuizDiagram,
  state: ReviseState,
  roundOffset = 0,
): ReviseQuestion | null {
  const questions = makeQuestions(diagram.scene);
  if (questions.length === 0) return null;
  const box = state.boxes[diagram.id]?.box ?? MIN_BOX;
  const index = Math.abs(box - MIN_BOX + roundOffset) % questions.length;
  return questions[index] ?? questions[0] ?? null;
}

/**
 * Practice mode: the question for a practice round, cycling through all questions in order.
 * Rotates by round only; box-based rotation would repeat a question on small diagrams.
 */
export function pickPracticeQuestion(diagram: QuizDiagram, round: number): ReviseQuestion | null {
  const questions = makeQuestions(diagram.scene);
  if (questions.length === 0) return null;
  const index = Math.abs(Math.floor(round)) % questions.length;
  return questions[index] ?? questions[0] ?? null;
}

/** Highlight target for revealing the answer after submission. */
export function answerHighlight(question: ReviseQuestion): Highlight {
  switch (question.target.kind) {
    case 'point':
      return { kind: 'vertex', id: question.target.pointId };
    case 'bar':
      return { kind: 'bar', id: question.target.barId };
    case 'curve':
      return { kind: 'polyline', id: question.target.polylineId };
  }
}

/** True when a live touch on `(target, norm)` hits the expected answer target. */
export function isTargetHit(
  question: ReviseQuestion,
  target: Target,
  norm: NormPoint,
): boolean {
  const touched = toTouchedTarget(target, norm);
  if (touched === null) return false;
  return grade(question, touched);
}

/**
 * Localized explanation of the correct answer when the student answers wrongly.
 * Uses coarse spatial position (`pos.*`) and speakable labels when present.
 */
export function describeCorrectAnswer(
  question: ReviseQuestion,
  scene: DiagramScene,
): string {
  const target = question.target;

  if (target.kind === 'point') {
    const pt = scene.points?.find((p) => p.id === target.pointId);
    const pos = pt ? getCoarsePosition({ x: pt.x, y: pt.y }) : t('pos.centre');
    const label = pt ? speakableName(pt.label ?? undefined, pt.id) : null;

    if (
      question.promptKey === 'revise.prompt.rightAngle' ||
      question.promptKey === 'revise.prompt.choice.rightAngle'
    ) {
      return label
        ? tf('revise.wrongRightAngle', { label, pos })
        : tf('revise.wrongCornerUnnamed', { pos });
    }
    return label
      ? tf('revise.wrongCorner', { label, pos })
      : tf('revise.wrongCornerUnnamed', { pos });
  }

  if (target.kind === 'bar') {
    const bar = scene.bars?.find((b) => b.id === target.barId);
    const pos = bar
      ? getCoarsePosition({ x: (bar.x0 + bar.x1) / 2, y: (bar.y_top + bar.y_base) / 2 })
      : t('pos.centre');
    // A bar id is internal ("b2"): name the bar only by its printed label, else by position.
    const label = bar?.label?.trim() || null;

    if (
      question.promptKey === 'revise.prompt.tallestBar' ||
      question.promptKey === 'revise.prompt.choice.tallestBar'
    ) {
      return label
        ? tf('revise.wrongTallestBar', { label, pos })
        : tf('revise.wrongBarUnnamed', { pos });
    }
    if (
      question.promptKey === 'revise.prompt.shortestBar' ||
      question.promptKey === 'revise.prompt.choice.shortestBar'
    ) {
      return label
        ? tf('revise.wrongShortestBar', { label, pos })
        : tf('revise.wrongBarUnnamed', { pos });
    }
    return label
      ? tf('revise.wrongBar', { label, pos })
      : tf('revise.wrongBarUnnamed', { pos });
  }

  const pos = getCoarsePosition({ x: target.x, y: target.y });
  if (question.promptKey === 'revise.prompt.curveLowest') {
    return tf('revise.wrongCurveLowest', { pos });
  }
  if (question.promptKey === 'revise.prompt.curveZero') {
    return tf('revise.wrongCurveZero', { pos });
  }
  return tf('revise.wrongCurveHighest', { pos });
}
