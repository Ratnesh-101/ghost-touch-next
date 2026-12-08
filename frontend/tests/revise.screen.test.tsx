/**
 * @vitest-environment jsdom
 */
/**
 * Revise from memory screen, mounted with fake drivers in jsdom.
 *
 * Covers:
 * - Memory (choice) questions: past-tense prompt, locked and silent canvas (zero haptics/tones/speech
 *   from touch), large accessible choice buttons in the overlay in diagram order, right/wrong
 *   feedback unlocking the canvas for feeling, wrong resets box to 1.
 * - Touch questions (when choices are not possible): spoken prompt makes clear they may feel the
 *   diagram, no label or title is spoken while searching, touching never submits, "This is my answer"
 *   with nothing felt does not mark wrong.
 * - Exit, storage, i18n (en/hi/gu), and canvas size/attribute stability across all phases.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VIEW_INSET_PX } from '../src/core/geometry';
import type { DiagramScene } from '../src/core/scene';
import { savedKindName, savedTitle, type SavedDiagram } from '../src/core/savedDiagrams';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { MemoryReviseStore, LocalStorageReviseStore, STORAGE_KEY_REVISE_STATE } from '../src/drivers/reviseStore';
import { setLang, t } from '../src/i18n';
import { Revise } from '../src/screens/Revise';

const SIZE = 400;
const CANVAS_SIZE = SIZE + 2 * VIEW_INSET_PX;

/** Tallest bar is "Tue" (7). Its title names the answer on purpose, to prove it is never spoken. */
const BAR_SCENE: DiagramScene = {
  kind: 'bar_chart',
  title: 'Tue is the tallest bar',
  bars: [
    { id: 'b1', label: 'Mon', value: 3, x0: 0.1, x1: 0.3, y_top: 0.7, y_base: 0.9 },
    { id: 'b2', label: 'Tue', value: 7, x0: 0.4, x1: 0.6, y_top: 0.1, y_base: 0.9 },
    { id: 'b3', label: 'Wed', value: 5, x0: 0.7, x1: 0.9, y_top: 0.3, y_base: 0.9 },
  ],
} as DiagramScene;

/** Bar chart with an unlabelled bar: cannot be offered as choices, so stays a touch question. */
const TOUCH_BAR_SCENE: DiagramScene = {
  kind: 'bar_chart',
  title: 'Mid is the tallest bar',
  bars: [
    { id: 'b1', label: 'Mon', value: 3, x0: 0.1, x1: 0.3, y_top: 0.7, y_base: 0.9 },
    { id: 'b2', label: '', value: 7, x0: 0.4, x1: 0.6, y_top: 0.1, y_base: 0.9 },
    { id: 'b3', label: 'Wed', value: 5, x0: 0.7, x1: 0.9, y_top: 0.3, y_base: 0.9 },
  ],
} as DiagramScene;

const ENTRY: SavedDiagram = {
  id: 'revise-bars-1',
  createdAt: 1_000,
  title: 'Tue is the tallest bar',
  thumbnailDataUrl: '',
  scene: BAR_SCENE,
  pinned: false,
};

const TOUCH_ENTRY: SavedDiagram = {
  id: 'revise-touch-bars-1',
  createdAt: 1_000,
  title: 'Mid is the tallest bar',
  thumbnailDataUrl: '',
  scene: TOUCH_BAR_SCENE,
  pinned: false,
};

type Speak = ReturnType<typeof vi.fn>;

interface Mounted {
  container: HTMLDivElement;
  root: Root;
  speak: Speak;
  vibrate: ReturnType<typeof vi.fn>;
  setTone: ReturnType<typeof vi.fn>;
  beep: ReturnType<typeof vi.fn>;
  onBack: ReturnType<typeof vi.fn>;
  store: MemoryDiagramStore;
  reviseStore: MemoryReviseStore;
}

const mounted: Mounted[] = [];
const restore: Array<() => void> = [];

function makeDrivers(store: MemoryDiagramStore, reviseStore: MemoryReviseStore | LocalStorageReviseStore): {
  drivers: Drivers;
  speak: Speak;
  vibrate: ReturnType<typeof vi.fn>;
  setTone: ReturnType<typeof vi.fn>;
  beep: ReturnType<typeof vi.fn>;
} {
  const speak = vi.fn();
  const vibrate = vi.fn();
  const setTone = vi.fn();
  const beep = vi.fn();
  const drivers = {
    haptics: { supported: true, lastResult: null, vibrate, stop: vi.fn() },
    audio: {
      unlock: vi.fn(),
      setTone,
      setGuideTone: vi.fn(),
      beep,
      playEarcon: vi.fn(),
      playClick: vi.fn(),
      state: 'running',
    },
    speech: { speak, stopSpeaking: vi.fn(), listen: vi.fn(), canSpeak: true, canListen: true },
    diagramStore: store,
    reviseStore,
  } as unknown as Drivers;
  return { drivers, speak, vibrate, setTone, beep };
}

async function mount(
  opts: {
    store?: MemoryDiagramStore;
    reviseStore?: MemoryReviseStore | LocalStorageReviseStore;
    entry?: SavedDiagram;
  } = {},
): Promise<Mounted> {
  const store = opts.store ?? new MemoryDiagramStore();
  if (opts.store === undefined) await store.put(opts.entry ?? ENTRY);
  const reviseStore = (opts.reviseStore ?? new MemoryReviseStore()) as MemoryReviseStore;
  const { drivers, speak, vibrate, setTone, beep } = makeDrivers(store, reviseStore);
  const onBack = vi.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(Revise, { drivers, onBack }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const m: Mounted = { container, root, speak, vibrate, setTone, beep, onBack, store, reviseStore };
  mounted.push(m);
  return m;
}

function phaseOf(m: Mounted): string | null {
  return m.container.querySelector('[data-testid="revise-root"]')?.getAttribute('data-phase') ?? null;
}

function button(m: Mounted, testId: string): HTMLButtonElement {
  const el = m.container.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
  if (!el) throw new Error(`missing ${testId}`);
  return el;
}

function canvasOf(m: Mounted): HTMLCanvasElement {
  const el = m.container.querySelector('canvas');
  if (!el) throw new Error('no canvas');
  return el;
}

/** Fire a pointer event at a unit-square position, the same way the Explore rig does. */
function pointer(m: Mounted, type: 'pointerdown' | 'pointermove' | 'pointerup', nx: number, ny: number): void {
  const event = new MouseEvent(type, {
    clientX: nx * SIZE + VIEW_INSET_PX,
    clientY: ny * SIZE + VIEW_INSET_PX,
    bubbles: true,
    cancelable: true,
  });
  Object.assign(event, { pointerId: 1 });
  act(() => {
    canvasOf(m).dispatchEvent(event);
  });
}

function touchBar(m: Mounted, nx: number, ny: number): void {
  pointer(m, 'pointerdown', nx, ny);
  pointer(m, 'pointerup', nx, ny);
}

function spoken(m: Mounted): string[] {
  return m.speak.mock.calls.map((call) => String(call[0]));
}

function clickButton(m: Mounted, testId: string): void {
  act(() => {
    button(m, testId).click();
  });
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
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
  globalThis.IS_REACT_ACT_ENVIRONMENT = undefined;
});

describe('Revise screen: memory (choice) question phase', () => {
  it('opens on a past-tense memory prompt, renders choices in diagram order in the overlay, and never speaks the title', async () => {
    const m = await mount();
    await flush();

    expect(phaseOf(m)).toBe('question');
    expect(m.container.querySelector('[data-testid="revise-root"]')?.getAttribute('data-mode')).toBe('choice');
    const lines = spoken(m);
    expect(lines.some((l) => l.includes(t('revise.prompt.choice.tallestBar')))).toBe(true);
    // The title names the answer; only the kind name may be spoken.
    expect(lines.some((l) => l.includes('Tue is the tallest bar'))).toBe(false);
    expect(lines.some((l) => l.includes('Diagram: Bar chart.'))).toBe(true);
    expect(lines.some((l) => l.includes('bar_chart'))).toBe(false);

    // Choice buttons are inside the absolute overlay over the canvas in diagram order.
    const overlay = m.container.querySelector('[data-testid="revise-overlay"]');
    expect(overlay).not.toBeNull();
    const choiceBtns = Array.from(
      overlay!.querySelectorAll<HTMLButtonElement>('[data-testid^="revise-choice-"]'),
    );
    expect(choiceBtns.map((b) => b.textContent)).toEqual(['Mon', 'Tue', 'Wed']);
    for (const btn of choiceBtns) {
      expect(btn.classList.contains('gt-control')).toBe(true);
      expect(btn.getAttribute('aria-label')).toBeTruthy();
    }

    // Touch-submit button is hidden during choice questions; canvas is locked from AT and focus.
    expect(m.container.querySelector('[data-testid="revise-submit"]')).toBeNull();
    expect(canvasOf(m).getAttribute('aria-hidden')).toBe('true');
    expect(canvasOf(m).getAttribute('tabindex')).toBe('-1');
  });

  it('locks and silences the canvas during a choice question (zero haptics, tones, or speech from touch)', async () => {
    const m = await mount();
    await flush();
    m.speak.mockClear();
    m.vibrate.mockClear();
    m.setTone.mockClear();
    m.beep.mockClear();

    pointer(m, 'pointerdown', 0.5, 0.5);
    pointer(m, 'pointermove', 0.5, 0.3);
    pointer(m, 'pointerup', 0.5, 0.3);

    expect(phaseOf(m)).toBe('question');
    expect(m.vibrate).not.toHaveBeenCalled();
    expect(m.setTone).not.toHaveBeenCalled();
    expect(m.beep).not.toHaveBeenCalled();
    expect(m.speak).not.toHaveBeenCalled();
    expect(m.reviseStore.load().boxes).toEqual({});
  });

  it('right choice says Right, advances the box, unlocks the canvas to feel it, then Next finishes', async () => {
    const m = await mount();
    await flush();
    m.speak.mockClear();

    clickButton(m, 'revise-choice-b2');

    expect(phaseOf(m)).toBe('feedback');
    expect(spoken(m).some((l) => l.includes(t('revise.right')))).toBe(true);
    expect(m.reviseStore.load().boxes[ENTRY.id]?.box).toBe(2);

    // Canvas is now unlocked and feeling the answer works!
    expect(m.container.querySelector('[data-testid="revise-overlay"]')).toBeNull();
    expect(canvasOf(m).getAttribute('aria-hidden')).toBeNull();
    m.speak.mockClear();
    touchBar(m, 0.5, 0.5);
    expect(spoken(m)).toContain(t('revise.hereItIs'));

    clickButton(m, 'revise-next');
    await flush();
    expect(phaseOf(m)).toBe('done');
    expect(spoken(m).some((l) => l === t('revise.sessionDone'))).toBe(true);
  });

  it('wrong choice names the correct answer, resets the box to 1, and unlocks the canvas', async () => {
    const m = await mount();
    await flush();
    m.speak.mockClear();

    clickButton(m, 'revise-choice-b1');

    expect(phaseOf(m)).toBe('feedback');
    const wrong = spoken(m).find((l) => l.startsWith('Not quite'));
    expect(wrong).toBeDefined();
    expect(wrong).toContain('Tue');
    expect(m.reviseStore.load().boxes[ENTRY.id]?.box).toBe(1);
    expect(m.container.querySelector('[data-testid="revise-overlay"]')).toBeNull();
  });

  it('provides translated past-tense memory prompts in hi (स्तंभ) and gu (સ્તંભ)', async () => {
    setLang('hi');
    const mHi = await mount();
    await flush();
    expect(spoken(mHi).some((l) => l.includes('स्तंभ'))).toBe(true);

    setLang('gu');
    const mGu = await mount();
    await flush();
    expect(spoken(mGu).some((l) => l.includes('સ્તંભ'))).toBe(true);
  });
});

describe('Revise screen: touch question phase (when choices cannot be offered)', () => {
  it('opens with a spoken prompt making clear the student may feel the diagram', async () => {
    const m = await mount({ entry: TOUCH_ENTRY });
    await flush();

    expect(phaseOf(m)).toBe('question');
    expect(m.container.querySelector('[data-testid="revise-root"]')?.getAttribute('data-mode')).toBe('touch');
    const lines = spoken(m);
    expect(lines.some((l) => l.includes(t('revise.prompt.tallestBar')))).toBe(true);
    expect(lines.some((l) => l.toLowerCase().includes('feel'))).toBe(true);
    expect(lines.some((l) => l.includes('Mid is the tallest bar'))).toBe(false);
    expect(m.container.querySelector('[data-testid="revise-overlay"]')).toBeNull();
  });

  it('feeling bars while searching speaks no bar label or value', async () => {
    const m = await mount({ entry: TOUCH_ENTRY });
    await flush();
    m.speak.mockClear();

    touchBar(m, 0.2, 0.8); // Mon
    touchBar(m, 0.5, 0.5); // unlabelled tallest bar
    touchBar(m, 0.8, 0.6); // Wed

    expect(phaseOf(m)).toBe('question');
    for (const line of spoken(m)) {
      expect(line).not.toMatch(/Mon|Wed|\b(3|5|7)\b/);
    }
    // The touches really landed on bars: submitting now names the wrong answer, not "nothing felt".
    clickButton(m, 'revise-submit');
    expect(spoken(m).some((l) => l.startsWith('Not quite'))).toBe(true);
    expect(spoken(m).some((l) => l === t('revise.nothingFelt'))).toBe(false);
  });

  it('touching never submits: a touch alone records no answer', async () => {
    const m = await mount({ entry: TOUCH_ENTRY });
    await flush();

    touchBar(m, 0.5, 0.5);

    expect(phaseOf(m)).toBe('question');
    expect(m.reviseStore.load().boxes).toEqual({});
  });

  it('"This is my answer" with nothing felt does not mark wrong', async () => {
    const m = await mount({ entry: TOUCH_ENTRY });
    await flush();

    clickButton(m, 'revise-submit');

    expect(phaseOf(m)).toBe('question');
    expect(spoken(m).some((l) => l === t('revise.nothingFelt'))).toBe(true);
    expect(m.reviseStore.load().boxes).toEqual({});
  });

  it('a right touch answer is marked right, then Next finishes the session', async () => {
    const m = await mount({ entry: TOUCH_ENTRY });
    await flush();

    touchBar(m, 0.5, 0.5);
    clickButton(m, 'revise-submit');

    expect(phaseOf(m)).toBe('feedback');
    expect(spoken(m).some((l) => l.includes(t('revise.right')))).toBe(true);
    expect(m.reviseStore.load().boxes[TOUCH_ENTRY.id]?.box).toBe(2);

    clickButton(m, 'revise-next');
    await flush();
    expect(phaseOf(m)).toBe('done');
    expect(spoken(m).some((l) => l === t('revise.sessionDone'))).toBe(true);
  });
});

describe('Revise screen: exit and storage', () => {
  it('Back calls onBack and speaks the stop notice', async () => {
    const m = await mount();
    await flush();

    clickButton(m, 'revise-back');

    expect(m.onBack).toHaveBeenCalledTimes(1);
    expect(spoken(m)).toContain(t('revise.stopped'));
  });

  it('with no saved diagrams it shows the empty message and Stop still works', async () => {
    const m = await mount({ store: new MemoryDiagramStore() });
    await flush();

    expect(phaseOf(m)).toBe('empty-saved');
    expect(spoken(m)).toContain(t('revise.emptySaved'));

    clickButton(m, 'revise-stop');
    expect(m.onBack).toHaveBeenCalledTimes(1);
  });

  it('a failing diagram store shows the error and does not throw', async () => {
    const store = new MemoryDiagramStore();
    store.failWith = 'blocked';
    const m = await mount({ store });
    await flush();

    expect(phaseOf(m)).toBe('error');
    expect(spoken(m)).toContain(t('revise.errorLoad'));
  });

  it('a store whose list() rejects shows the error instead of hanging on loading', async () => {
    const store = new MemoryDiagramStore();
    vi.spyOn(store, 'list').mockRejectedValue(new Error('idb gone'));
    const m = await mount({ store });
    await flush();

    expect(phaseOf(m)).toBe('error');
  });

  it('corrupt saved revise state is treated as empty and the quiz still opens', async () => {
    localStorage.setItem(STORAGE_KEY_REVISE_STATE, '{not json');
    const m = await mount({ reviseStore: new LocalStorageReviseStore() });
    await flush();

    expect(phaseOf(m)).toBe('question');
  });

  it('removing a saved diagram drops its revise state', () => {
    const store = new MemoryReviseStore({
      version: 1,
      boxes: { [ENTRY.id]: { box: 3, dueAt: 5, lastReviewedAt: 1 } },
    });
    store.removeDiagram(ENTRY.id);
    expect(store.load().boxes).toEqual({});
  });
});

describe('Revise quiz kind name', () => {
  it('speaks a readable English kind name, never the raw slug', () => {
    expect(savedKindName(BAR_SCENE, 'en')).toBe('Bar chart');
    expect(savedKindName({ ...BAR_SCENE, kind: 'function_graph' } as DiagramScene, 'en')).toBe('Graph');
    expect(savedKindName({ ...BAR_SCENE, kind: 'geometry' } as DiagramScene, 'en')).toBe('Geometry');
  });

  it('uses the localized name in hi and gu, and leaves English saved titles as the raw slug', () => {
    expect(savedKindName(BAR_SCENE, 'hi')).toBe('बार चार्ट');
    expect(savedKindName(BAR_SCENE, 'gu')).toBe('સ્તંભ આલેખ');
    // Requirement 11.1: the saved-list title in English is unchanged.
    expect(savedTitle({ ...BAR_SCENE, title: undefined } as DiagramScene, 'en')).toBe('bar_chart');
  });
});

describe('Revise screen: canvas stability', () => {
  it('keeps the canvas size and attributes across choice question, feedback and done', async () => {
    const m = await mount();
    await flush();
    const canvas = canvasOf(m);
    const before = { w: canvas.width, h: canvas.height, style: canvas.getAttribute('style') };

    clickButton(m, 'revise-choice-b2');
    expect(phaseOf(m)).toBe('feedback');
    expect({ w: canvas.width, h: canvas.height, style: canvas.getAttribute('style') }).toEqual(before);

    clickButton(m, 'revise-next');
    await flush();
    expect(phaseOf(m)).toBe('done');
    expect({ w: canvas.width, h: canvas.height, style: canvas.getAttribute('style') }).toEqual(before);
  });

  it('the canvas label does not name any answer', async () => {
    const m = await mount();
    await flush();
    // With speech available the label is omitted (review item 5); when present it must not name an answer.
    const label = canvasOf(m).getAttribute('aria-label') ?? '';
    expect(label).not.toMatch(/Mon|Tue|Wed/);
  });
});
