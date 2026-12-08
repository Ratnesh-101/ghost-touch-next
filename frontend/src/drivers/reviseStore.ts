/**
 * ReviseStore driver — persists spaced-repetition Leitner box state for saved diagrams.
 *
 * Per architecture rules (tech.md): browser storage access lives only in `drivers/`.
 * Safe when localStorage is blocked, unavailable, or contains corrupt JSON: always
 * passes data through `sanitizeReviseState` / `pruneReviseState` and never throws.
 */

import {
  emptyReviseState,
  pruneReviseState,
  sanitizeReviseState,
  type QuizDiagram,
  type ReviseState,
} from '../core/revise';
import { safeGet, safeSet } from './storage';

export const STORAGE_KEY_REVISE_STATE = 'gt_revise_state';

export interface ReviseStore {
  load(): ReviseState;
  save(state: ReviseState): void;
  removeDiagram(diagramId: string): void;
  prune(validDiagramsOrIds: readonly (QuizDiagram | string)[]): ReviseState;
}

/**
 * In-memory ReviseStore for unit tests.
 */
export class MemoryReviseStore implements ReviseStore {
  private state: ReviseState;

  constructor(initial?: unknown) {
    this.state = initial !== undefined ? sanitizeReviseState(initial) : emptyReviseState();
  }

  load(): ReviseState {
    return this.state;
  }

  save(state: ReviseState): void {
    this.state = sanitizeReviseState(state);
  }

  removeDiagram(diagramId: string): void {
    const clean = sanitizeReviseState(this.state);
    if (!Object.prototype.hasOwnProperty.call(clean.boxes, diagramId)) return;
    const nextBoxes: Record<string, (typeof clean.boxes)[string]> = {};
    for (const [id, progress] of Object.entries(clean.boxes)) {
      if (id !== diagramId) nextBoxes[id] = progress;
    }
    this.state = { version: 1, boxes: nextBoxes };
  }

  prune(validDiagramsOrIds: readonly (QuizDiagram | string)[]): ReviseState {
    this.state = pruneReviseState(this.state, validDiagramsOrIds);
    return this.state;
  }
}

/**
 * localStorage-backed ReviseStore. Never throws even when localStorage is
 * blocked or contains corrupt data; keeps an in-memory fallback for the
 * current session if storage writes fail.
 */
export class LocalStorageReviseStore implements ReviseStore {
  private fallback: ReviseState = emptyReviseState();
  /** True when the last save did not reach storage; this session's state then wins over storage. */
  private unsaved = false;

  constructor(private readonly storageKey: string = STORAGE_KEY_REVISE_STATE) {}

  load(): ReviseState {
    if (this.unsaved) {
      return this.fallback;
    }
    const raw = safeGet(this.storageKey);
    if (raw === null) {
      return this.fallback;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      const clean = sanitizeReviseState(parsed);
      this.fallback = clean;
      return clean;
    } catch {
      return this.fallback;
    }
  }

  save(state: ReviseState): void {
    const clean = sanitizeReviseState(state);
    this.fallback = clean;
    const json = JSON.stringify(clean);
    try {
      safeSet(this.storageKey, json);
    } catch {
      // Storage blocked or quota exceeded; fallback holds session state safely.
    }
    // safeSet swallows errors, so confirm the write by reading it back.
    this.unsaved = safeGet(this.storageKey) !== json;
  }

  removeDiagram(diagramId: string): void {
    const current = this.load();
    if (!Object.prototype.hasOwnProperty.call(current.boxes, diagramId)) return;
    const nextBoxes: Record<string, (typeof current.boxes)[string]> = {};
    for (const [id, progress] of Object.entries(current.boxes)) {
      if (id !== diagramId) nextBoxes[id] = progress;
    }
    this.save({ version: 1, boxes: nextBoxes });
  }

  prune(validDiagramsOrIds: readonly (QuizDiagram | string)[]): ReviseState {
    const current = this.load();
    const pruned = pruneReviseState(current, validDiagramsOrIds);
    if (Object.keys(pruned.boxes).length !== Object.keys(current.boxes).length) {
      this.save(pruned);
    }
    return pruned;
  }
}
