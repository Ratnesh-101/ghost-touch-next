/**
 * @vitest-environment jsdom
 */
/**
 * Regression tests for the second Revise review (docs/handoffs/REVISE_REVIEW_agy.md).
 * One block per finding. Each was written to fail before its fix.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeQuestions, emptyReviseState, type QuizDiagram } from '../src/core/revise';
import type { DiagramScene } from '../src/core/scene';
import type { SavedDiagram } from '../src/core/savedDiagrams';
import { VIEW_INSET_PX } from '../src/core/geometry';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { LocalStorageReviseStore, MemoryReviseStore } from '../src/drivers/reviseStore';
import { pickPracticeQuestion } from '../src/flow/revise';
import { setLang, t } from '../src/i18n';
import { Revise } from '../src/screens/Revise';

const SIZE = 400;
const CANVAS_SIZE = SIZE + 2 * VIEW_INSET_PX;

/** Two bars give exactly two questions: tallest and shortest. */
const TWO_BAR_SCENE: DiagramScene = {
  kind: 'bar_chart',
  bars: [
    { id: 'b1', label: 'Mon', value: 3, x0: 0.1, x1: 0.3, y_top: 0.7, y_base: 0.9 },
    { id: 'b2', label: 'Tue', value: 7, x0: 0.4, x1: 0.6, y_top: 0.1, y_base: 0.9 },
  ],
} as DiagramScene;

const TWO_BAR_ENTRY: SavedDiagram = {
  id: 'review2-bars',
  createdAt: 1,
  title: 'Two bars',
  thumbnailDataUrl: '',
  scene: TWO_BAR_SCENE,
  pinned: false,
};

// 1. Practice rotation must cycle through the questions by round, not by box.
describe('review 1: practice rotation', () => {
  it('a two-question diagram asks a different question on the next practice round', () => {
    const diagram: QuizDiagram = { id: TWO_BAR_ENTRY.id, scene: TWO_BAR_SCENE };
    expect(makeQuestions(TWO_BAR_SCENE)).toHaveLength(2);
    const first = pickPracticeQuestion(diagram, 0);
    const second = pickPracticeQuestion(diagram, 1);
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(second?.id).not.toBe(first?.id);
    // And it cycles back after all questions have been asked.
    expect(pickPracticeQuestion(diagram, 2)?.id).toBe(first?.id);
  });
});

// 3, 4 and 6 use a mounted screen. Helpers are copied from revise.screen.test.tsx.
interface Mounted {
  container: HTMLDivElement;
  root: Root;
  speak: ReturnType<typeof vi.fn>;
  stopSpeaking: ReturnType<typeof vi.fn>;
  drivers: Drivers;
  reviseStore: MemoryReviseStore;
}
const mounted: Mounted[] = [];
const restore: Array<() => void> = [];

async function mount(opts: { canSpeak?: boolean; withEntry?: boolean } = {}): Promise<Mounted> {
  const store = new MemoryDiagramStore();
  if (opts.withEntry !== false) await store.put(TWO_BAR_ENTRY);
  const reviseStore = new MemoryReviseStore();
  const speak = vi.fn();
  const stopSpeaking = vi.fn();
  const drivers = {
    haptics: { supported: true, lastResult: null, vibrate: vi.fn(), stop: vi.fn(), onPulse: undefined },
    audio: { unlock: vi.fn(), setTone: vi.fn(), beep: vi.fn(), playEarcon: vi.fn(), state: 'running' },
    speech: { speak, stopSpeaking, listen: vi.fn(), canSpeak: opts.canSpeak ?? true, canListen: true },
    diagramStore: store,
    reviseStore,
  } as unknown as Drivers;
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(Revise, { drivers, onBack: vi.fn() }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const m: Mounted = { container, root, speak, stopSpeaking, drivers, reviseStore };
  mounted.push(m);
  return m;
}

function q(m: Mounted, selector: string): HTMLElement | null {
  return m.container.querySelector<HTMLElement>(selector);
}

function pointerAt(m: Mounted, type: 'pointerdown' | 'pointerup', nx: number, ny: number): void {
  const canvas = q(m, 'canvas');
  if (!canvas) throw new Error('no canvas');
  const event = new MouseEvent(type, {
    clientX: nx * SIZE + VIEW_INSET_PX,
    clientY: ny * SIZE + VIEW_INSET_PX,
    bubbles: true,
    cancelable: true,
  });
  Object.assign(event, { pointerId: 1 });
  act(() => {
    canvas.dispatchEvent(event);
  });
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  setLang('en');
  const proto = HTMLCanvasElement.prototype;
  const origRect = proto.getBoundingClientRect;
  const origContext = proto.getContext;
  proto.getBoundingClientRect = function rect(): DOMRect {
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: CANVAS_SIZE,
      bottom: CANVAS_SIZE,
      width: CANVAS_SIZE,
      height: CANVAS_SIZE,
      toJSON: () => ({}),
    } as DOMRect;
  };
  proto.getContext = (() => null) as typeof proto.getContext;
  restore.push(() => {
    proto.getBoundingClientRect = origRect;
    proto.getContext = origContext;
  });
  localStorage.clear();
});

afterEach(() => {
  for (const m of mounted.splice(0)) {
    act(() => m.root.unmount());
    m.container.remove();
  }
  for (const undo of restore.splice(0)) undo();
  localStorage.clear();
  vi.restoreAllMocks();
  globalThis.IS_REACT_ACT_ENVIRONMENT = undefined;
});

// 3. Leaving by any route must stop speech already in progress.
describe('review 3: leaving stops speech', () => {
  it('unmounting Revise (system Back, TalkBack Back) stops speech in progress', async () => {
    const m = await mount();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    act(() => m.root.unmount());
    m.container.remove();
    mounted.splice(mounted.indexOf(m), 1);
    expect(m.stopSpeaking).toHaveBeenCalled();
  });
});

// 4. Corrupt or blocked localStorage must not lose the session's answers.
describe('review 4: storage fallback', () => {
  const KEY = 'review2_revise_state';

  it('a blocked write keeps this session answer over stale stored JSON', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 1, boxes: { old: { box: 1, dueAt: 0, lastReviewedAt: 0 } } }),
    );
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const store = new LocalStorageReviseStore(KEY);
    store.save({ version: 1, boxes: { fresh: { box: 2, dueAt: 5, lastReviewedAt: 1 } } });
    expect(Object.keys(store.load().boxes)).toEqual(['fresh']);
  });

  it('corrupt stored JSON does not discard a session answer that was saved', () => {
    localStorage.setItem(KEY, '{bad json');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const store = new LocalStorageReviseStore(KEY);
    store.save({ version: 1, boxes: { fresh: { box: 3, dueAt: 5, lastReviewedAt: 1 } } });
    expect(store.load().boxes['fresh']?.box).toBe(3);
  });

  it('a working store still round-trips', () => {
    const store = new LocalStorageReviseStore(KEY);
    store.save({ version: 1, boxes: { a: { box: 4, dueAt: 9, lastReviewedAt: 2 } } });
    expect(new LocalStorageReviseStore(KEY).load().boxes['a']?.box).toBe(4);
    expect(emptyReviseState().boxes).toEqual({});
  });
});

// 5. Canvas label is suppressed when speech works, as on Explore.
describe('review 5: canvas label with speech', () => {
  it('omits the canvas aria-label when the browser can speak', async () => {
    const m = await mount({ canSpeak: true });
    expect(q(m, 'canvas')?.getAttribute('aria-label')).toBeNull();
  });

  it('keeps the canvas aria-label when speech is unavailable', async () => {
    const m = await mount({ canSpeak: false });
    expect(q(m, 'canvas')?.getAttribute('aria-label')).toBe(t('revise.canvasLabel'));
  });
});

// 6. The top-left mark must not claim a Home action the screen does not perform.
describe('review 6: home mark', () => {
  it('is decorative on Revise, not a Home button', async () => {
    const m = await mount();
    expect(q(m, '[data-testid="home-logo"]')).toBeNull();
  });
});

// 7a. Overlay text repeats the live status; hide the copy from screen readers.
describe('review 7: overlay and feedback speech', () => {
  it('the overlay copy is hidden from assistive technology', async () => {
    const m = await mount({ withEntry: false });
    const overlay = q(m, '[data-testid="revise-overlay"] p');
    expect(overlay).not.toBeNull();
    expect(overlay?.getAttribute('aria-hidden')).toBe('true');
  });

  // 7b. "Here it is." must reach the status line when speech is unavailable.
  it('feeling the answer in feedback updates the status line', async () => {
    const m = await mount({ canSpeak: false });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    act(() => {
      q(m, '[data-testid="revise-choice-b2"]')?.click();
    });
    expect(m.container.querySelector('[data-testid="revise-root"]')?.getAttribute('data-phase')).toBe(
      'feedback',
    );
    pointerAt(m, 'pointerdown', 0.5, 0.5);
    pointerAt(m, 'pointerup', 0.5, 0.5);
    expect(q(m, '.gt-revise__status')?.textContent).toBe(t('revise.hereItIs'));
  });
});

// 8. Fallback haptic pulse must draw its rings when the canvas is unlocked, and stay silent when locked.
describe('review 8: fallback pulse ring', () => {
  it('a pulse renders the outer ring, and the inner ring for a corner, after unlocking on feedback', async () => {
    const m = await mount();
    const haptics = m.drivers.haptics as unknown as { onPulse?: (k: 'corner' | 'line') => void };
    expect(typeof haptics.onPulse).toBe('function');
    // Locked during choice question: no pulse ring appears.
    act(() => {
      haptics.onPulse?.('corner');
    });
    expect(q(m, '.gt-explore__ring--outer')).toBeNull();

    // Answer the choice question to unlock the canvas in feedback.
    act(() => {
      q(m, '[data-testid="revise-choice-b2"]')?.click();
    });
    act(() => {
      haptics.onPulse?.('corner');
    });
    expect(q(m, '.gt-explore__ring--outer')).not.toBeNull();
    expect(q(m, '.gt-explore__ring--inner')).not.toBeNull();
  });
});
