/**
 * Revise from memory screen — offline, deterministic spaced-repetition recall
 * quiz over saved diagrams.
 *
 * The student answers by touch on a blank-labelled canvas (same hitTest/engine
 * haptics and tones as Explore, with zero spoken labels or values during the
 * question), then confirms with "This is my answer". Back / Stop always work
 * and immediately silence all audio, haptics, and speech.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
  type PointerEvent,
} from 'react';
import { AccessibleButton } from '../components/AccessibleButton';
import { BackChevron } from '../components/BackChevron';
import { HomeLogo } from '../components/HomeLogo';
import { Mascot } from '../components/Mascot';
import { SpookyScene } from '../components/SpookyScene';
import { StatusText } from '../components/StatusText';
import {
  makeInsetViewport,
  toNorm,
  toScreen,
  type ScreenPoint,
  type Viewport,
} from '../core/geometry';
import {
  emptyReviseState,
  grade,
  gradeChoice,
  makeQuestions,
  pickDue,
  pruneReviseState,
  recordAnswer,
  type ReviseQuestion,
  type ReviseState,
  type TouchedTarget,
} from '../core/revise';
import { savedKindName, type SavedDiagram } from '../core/savedDiagrams';
import type { DiagramScene } from '../core/scene';
import type { Target } from '../core/hitTest';
import {
  FallbackHapticDriver,
  LocalStorageReviseStore,
  runEffects,
  runProximityEffects,
  type Drivers,
  type ReviseStore,
} from '../drivers';
import type { PulseKind } from '../drivers/haptics';
import { leaveReviseEntry } from '../drivers/navigation';
import { reconcileCanvasBox, type CanvasBox } from '../flow/canvasSize';
import {
  CENTRE_TICK_MS,
  checkCentreTick,
  checkTwoFingerSwipeDown,
  createHoldKeepAliveTimer,
  DEFAULT_HAPTICS,
  DEFAULT_HEARTBEAT,
  DEFAULT_PROXIMITY,
  DEFAULT_RADII,
  getHeldMs,
  getStoredCornerHeartbeatSetting,
  getStoredFindingSoundSetting,
  getStoredGraphScanSetting,
  getStoredStickyLineSetting,
  initialAxisState,
  initialCentreTickState,
  initialHeartbeatState,
  initialPageEdgeState,
  initialProximityState,
  initialState,
  joinAnnouncements,
  processPointerMove,
  proximityStep,
  rearmCentreTick,
  resetStickyHoldOnLift,
  scanTone,
  seedAxisState,
  step,
  STICKY_RADIUS_PX,
  subscribeSettings,
  updateStickyHoldState,
  type AxisTrackerState,
  type CentreTickState,
  type EngineState,
  type HeartbeatState,
  type HoldKeepAliveTimer,
  type PageEdgeState,
  type PointerHistory,
  type ProximityState,
  type StickyHoldState,
} from '../flow/explore';
import {
  answerHighlight,
  describeCorrectAnswer,
  isChoiceQuestion,
  isTargetHit,
  listPracticeDiagrams,
  nonSpeechEffects,
  pickPracticeQuestion,
  pickQuestionForDiagram,
  questionPromptText,
  toTouchedTarget,
} from '../flow/revise';
import { getLang, LANG_BCP47, subscribeLang, t, tf, type Lang } from '../i18n';
import {
  createCanvasRectCache,
  promoteOldestPointer,
  renderHighlightElement,
  selfHealPrimaryPointer,
  shouldSuppressCanvasAriaLabel,
  useTouchTap,
  type CanvasRectCache,
} from './Explore';
import '../styles/revise.css';
import '../styles/topbar.css';

export type RevisePhase =
  | 'loading'
  | 'error'
  | 'empty-saved'
  | 'empty-quizzable'
  | 'nothing-due'
  | 'question'
  | 'feedback'
  | 'done';

export interface ReviseProps {
  drivers: Drivers;
  onBack: () => void;
  /** Optional clock override for deterministic tests. */
  nowMs?: () => number;
}

const DEFAULT_CENTRE_RING_PX = 24;

function renderBlankScene(
  offscreen: HTMLCanvasElement,
  view: Viewport,
  dpr: number,
  scene: DiagramScene | null,
): void {
  const { canvasWidth: w, canvasHeight: h } = view;
  offscreen.width = Math.max(1, Math.round(w * dpr));
  offscreen.height = Math.max(1, Math.round(h * dpr));
  const ctx = offscreen.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0b0e0c';
  ctx.fillRect(0, 0, w, h);

  if (!scene) return;

  // Faint centre ring + dot for orientation (same as Explore)
  const cx = w / 2;
  const cy = h / 2;
  ctx.strokeStyle = 'rgba(57, 255, 136, 0.28)';
  ctx.lineWidth = 1;
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.arc(cx, cy, DEFAULT_CENTRE_RING_PX, 0, Math.PI * 2);
  ctx.stroke();
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

  ctx.fillStyle = 'rgba(57, 255, 136, 0.28)';
  ctx.beginPath();
  ctx.arc(cx, cy, 2, 0, Math.PI * 2);
  ctx.fill();

  // Glowing green lines — NO text labels or values anywhere on the blank canvas!
  ctx.strokeStyle = '#39ff88';
  ctx.lineWidth = 4;
  ctx.shadowColor = '#39ff88';
  ctx.shadowBlur = 12;

  if (scene.axes?.x_axis_y != null) {
    const p1 = toScreen({ x: 0, y: scene.axes.x_axis_y }, view);
    const p2 = toScreen({ x: 1, y: scene.axes.x_axis_y }, view);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }
  if (scene.axes?.y_axis_x != null) {
    const p1 = toScreen({ x: scene.axes.y_axis_x, y: 0 }, view);
    const p2 = toScreen({ x: scene.axes.y_axis_x, y: 1 }, view);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  const pointMap = new Map<string, { x: number; y: number }>();
  for (const p of scene.points ?? []) {
    pointMap.set(p.id, p);
  }
  for (const s of scene.segments ?? []) {
    const a = pointMap.get(s.a);
    const b = pointMap.get(s.b);
    if (a && b) {
      const sa = toScreen(a, view);
      const sb = toScreen(b, view);
      ctx.beginPath();
      ctx.moveTo(sa.x, sa.y);
      ctx.lineTo(sb.x, sb.y);
      ctx.stroke();
    }
  }

  for (const poly of scene.polylines ?? []) {
    if (poly.points && poly.points.length > 1) {
      const first = poly.points[0];
      if (first) {
        ctx.beginPath();
        const start = toScreen({ x: Number(first[0]), y: Number(first[1]) }, view);
        ctx.moveTo(start.x, start.y);
        for (let i = 1; i < poly.points.length; i++) {
          const pt = poly.points[i];
          if (pt) {
            const sp = toScreen({ x: Number(pt[0]), y: Number(pt[1]) }, view);
            ctx.lineTo(sp.x, sp.y);
          }
        }
        ctx.stroke();
      }
    }
  }

  for (const b of scene.bars ?? []) {
    const topLeft = toScreen({ x: Math.min(b.x0, b.x1), y: Math.min(b.y_top, b.y_base) }, view);
    const bottomRight = toScreen({ x: Math.max(b.x0, b.x1), y: Math.max(b.y_top, b.y_base) }, view);
    ctx.strokeRect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y);
  }

  // Vertex dots without labels
  ctx.shadowBlur = 0;
  for (const p of scene.points ?? []) {
    const sp = toScreen(p, view);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#e8ffe8';
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function Revise({ drivers, onBack, nowMs }: ReviseProps): JSX.Element {
  const currentLang = useSyncExternalStore(subscribeLang, getLang, getLang);
  const langRef = useRef<Lang>(currentLang);
  langRef.current = currentLang;

  const fallbackStoreRef = useRef<ReviseStore | null>(null);
  const getReviseStore = (): ReviseStore => {
    if (drivers.reviseStore) return drivers.reviseStore;
    if (!fallbackStoreRef.current) {
      fallbackStoreRef.current = new LocalStorageReviseStore();
    }
    return fallbackStoreRef.current;
  };

  const getNow = useCallback((): number => (nowMs ? nowMs() : Date.now()), [nowMs]);

  const [phase, setPhase] = useState<RevisePhase>('loading');
  const phaseRef = useRef<RevisePhase>('loading');
  phaseRef.current = phase;

  const [statusMessage, setStatusMessage] = useState<string>(() => t('revise.loading'));
  const [currentDiagram, setCurrentDiagram] = useState<SavedDiagram | null>(null);
  const currentDiagramRef = useRef<SavedDiagram | null>(null);
  currentDiagramRef.current = currentDiagram;

  const [currentQuestion, setCurrentQuestion] = useState<ReviseQuestion | null>(null);
  const currentQuestionRef = useRef<ReviseQuestion | null>(null);
  currentQuestionRef.current = currentQuestion;

  const [pulse, setPulse] = useState<{ kind: PulseKind; x: number; y: number } | null>(null);
  const pulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const diagramsRef = useRef<SavedDiagram[]>([]);
  const reviseStateRef = useRef<ReviseState>(emptyReviseState());
  const practiceModeRef = useRef<boolean>(false);
  const practiceQueueRef = useRef<SavedDiagram[]>([]);
  const practiceIndexRef = useRef<number>(0);
  const practiceRoundRef = useRef<number>(0);
  const lastFeltTargetRef = useRef<TouchedTarget | null>(null);
  const announcedCorrectFeelRef = useRef<boolean>(false);
  const seenTouchHintRef = useRef<boolean>(false);
  const seenChoiceHintRef = useRef<boolean>(false);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const firstChoiceBtnRef = useRef<HTMLButtonElement>(null);
  const submitBtnRef = useRef<HTMLButtonElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const practiceBtnRef = useRef<HTMLButtonElement>(null);

  const activeRef = useRef(true);
  const leavingRef = useRef(false);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const canvasRectCache = useRef<CanvasRectCache>(createCanvasRectCache());
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasBoxRef = useRef<CanvasBox | null>(null);
  const viewportRef = useRef<Viewport>(makeInsetViewport(300, 300));
  const pendingCursor = useRef<ScreenPoint | null>(null);
  const rafId = useRef<number | null>(null);

  const engineState = useRef<EngineState>(initialState());
  const heartbeatState = useRef<HeartbeatState>(initialHeartbeatState());
  const proximityState = useRef<ProximityState>(initialProximityState());
  const centreTickState = useRef<CentreTickState>(initialCentreTickState());
  const axisState = useRef<AxisTrackerState>(initialAxisState());
  const pageEdgeState = useRef<PageEdgeState>(initialPageEdgeState());
  const prevTargetRef = useRef<Target>({ kind: 'none' });
  const stickyHoldRef = useRef<StickyHoldState>(resetStickyHoldOnLift());
  const activePointers = useRef<Map<number, PointerHistory>>(new Map());
  const primaryPointerId = useRef<number | null>(null);
  const keepAliveTimer = useRef<HoldKeepAliveTimer | null>(null);

  const findingSoundSettingRef = useRef<boolean>(getStoredFindingSoundSetting());
  const graphScanSettingRef = useRef<boolean>(getStoredGraphScanSetting());
  const stickyLineSettingRef = useRef<boolean>(getStoredStickyLineSetting());
  const cornerHeartbeatSettingRef = useRef<boolean>(getStoredCornerHeartbeatSetting());

  useEffect(() => {
    return subscribeSettings(() => {
      findingSoundSettingRef.current = getStoredFindingSoundSetting();
      graphScanSettingRef.current = getStoredGraphScanSetting();
      stickyLineSettingRef.current = getStoredStickyLineSetting();
      cornerHeartbeatSettingRef.current = getStoredCornerHeartbeatSetting();
    });
  }, []);

  const say = useCallback(
    (text: string): void => {
      setStatusMessage(text);
      try {
        drivers.speech.speak(text, LANG_BCP47[langRef.current] ?? 'en-IN');
      } catch {
        // speech is best-effort
      }
    },
    [drivers.speech],
  );

  const sendProximityLift = useCallback((now = performance.now()): void => {
    const { state } = proximityStep(proximityState.current, { kind: 'lift', t: now });
    proximityState.current = state;
  }, []);

  const stopAllFeedback = useCallback((): void => {
    keepAliveTimer.current?.stop();
    sendProximityLift();
    activePointers.current.clear();
    primaryPointerId.current = null;
    prevTargetRef.current = { kind: 'none' };
    stickyHoldRef.current = resetStickyHoldOnLift();
    heartbeatState.current = initialHeartbeatState();
    pageEdgeState.current = initialPageEdgeState();
    const { state, effects } = step(engineState.current, {
      kind: 'lift',
      t: performance.now(),
    });
    engineState.current = state;
    runEffects(nonSpeechEffects(effects), drivers);
    try {
      drivers.audio.setTone(null);
      drivers.audio.setGuideTone?.(null);
      drivers.haptics.stop();
    } catch {
      // ignore
    }
  }, [drivers, sendProximityLift]);

  const stopAllSoundAndSpeech = useCallback((): void => {
    stopAllFeedback();
    try {
      drivers.speech.stopSpeaking?.();
    } catch {
      // ignore
    }
  }, [drivers.speech, stopAllFeedback]);

  const isCanvasLocked = useCallback((): boolean => {
    return phaseRef.current === 'question' && isChoiceQuestion(currentQuestionRef.current);
  }, []);

  const draw = useCallback((view: Viewport, cursor: ScreenPoint | null): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { canvasWidth: w, canvasHeight: h } = view;
    ctx.clearRect(0, 0, w, h);

    const offscreen = offscreenCanvasRef.current;
    if (offscreen) {
      ctx.drawImage(offscreen, 0, 0, w, h);
    }

    const q = currentQuestionRef.current;
    const sc = currentDiagramRef.current?.scene ?? null;
    const locked = phaseRef.current === 'question' && isChoiceQuestion(q);
    if (phaseRef.current === 'feedback' && q && sc) {
      renderHighlightElement(ctx, view, sc, answerHighlight(q));
      if (q.target.kind === 'curve') {
        const sp = toScreen({ x: q.target.x, y: q.target.y }, view);
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 12, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#a6ffcc';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 12, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (
      cursor !== null &&
      !locked &&
      (phaseRef.current === 'question' || phaseRef.current === 'feedback')
    ) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cursor.x, cursor.y, 5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cursor.x, cursor.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, []);

  const scheduleDraw = useCallback(
    (view: Viewport, cursor: ScreenPoint | null): void => {
      pendingCursor.current = cursor;
      if (rafId.current === null && typeof requestAnimationFrame !== 'undefined') {
        rafId.current = requestAnimationFrame(() => {
          rafId.current = null;
          draw(viewportRef.current ?? view, pendingCursor.current);
        });
      } else if (typeof requestAnimationFrame === 'undefined') {
        draw(view, cursor);
      }
    },
    [draw],
  );

  const redrawBlankScene = useCallback(
    (scene: DiagramScene | null): void => {
      if (typeof document === 'undefined') return;
      if (!offscreenCanvasRef.current) {
        offscreenCanvasRef.current = document.createElement('canvas');
      }
      const dpr = canvasBoxRef.current?.dpr ?? 1;
      renderBlankScene(offscreenCanvasRef.current, viewportRef.current, dpr, scene);
      scheduleDraw(viewportRef.current, null);
    },
    [scheduleDraw],
  );

  const updateDimensions = useCallback((): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvasRectCache.current.update(canvas);
    if (!rect) return;
    const container = canvas.parentElement;
    const measured =
      container && container.clientWidth > 0 && container.clientHeight > 0
        ? { width: container.clientWidth, height: container.clientHeight }
        : { width: rect.width, height: rect.height };
    const rawDpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    const { box, changed } = reconcileCanvasBox(canvasBoxRef.current, measured, rawDpr, 2);
    canvasBoxRef.current = box;
    if (!changed) return;

    canvas.width = box.bitmapWidth;
    canvas.height = box.bitmapHeight;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(box.dpr, 0, 0, box.dpr, 0, 0);
    }
    const view = makeInsetViewport(box.cssWidth, box.cssHeight);
    viewportRef.current = view;
    if (!offscreenCanvasRef.current && typeof document !== 'undefined') {
      offscreenCanvasRef.current = document.createElement('canvas');
    }
    if (offscreenCanvasRef.current) {
      const locked = isCanvasLocked();
      renderBlankScene(
        offscreenCanvasRef.current,
        view,
        box.dpr,
        locked ? null : (currentDiagramRef.current?.scene ?? null),
      );
    }
    draw(view, pendingCursor.current);
  }, [draw, isCanvasLocked]);

  const startQuestion = useCallback(
    (diagram: SavedDiagram, question: ReviseQuestion): void => {
      stopAllFeedback();
      setPulse(null);
      lastFeltTargetRef.current = null;
      announcedCorrectFeelRef.current = false;
      engineState.current = initialState();
      heartbeatState.current = initialHeartbeatState();
      centreTickState.current = initialCentreTickState();
      axisState.current = initialAxisState();
      pageEdgeState.current = initialPageEdgeState();
      prevTargetRef.current = { kind: 'none' };
      stickyHoldRef.current = resetStickyHoldOnLift();

      currentDiagramRef.current = diagram;
      currentQuestionRef.current = question;
      phaseRef.current = 'question';
      setCurrentDiagram(diagram);
      setCurrentQuestion(question);
      setPhase('question');

      const choiceMode = isChoiceQuestion(question);
      // Choice questions lock and blank the canvas so nothing shows or plays until answered.
      redrawBlankScene(choiceMode ? null : diagram.scene);

      // Kind name only: a scene title can name the answer, and nothing may leak while searching.
      const title = savedKindName(diagram.scene, langRef.current);
      const parts = [tf('revise.diagramLabel', { title }), questionPromptText(question)];
      if (choiceMode) {
        if (!seenChoiceHintRef.current) {
          seenChoiceHintRef.current = true;
          parts.push(t('revise.choiceHint'));
        }
      } else if (!seenTouchHintRef.current) {
        seenTouchHintRef.current = true;
        parts.push(t('revise.touchHint'));
      }
      say(joinAnnouncements(parts));
    },
    [redrawBlankScene, say, stopAllFeedback],
  );

  // Connect fallback haptic pulse ring for non-vibrating browsers
  useEffect(() => {
    const haptics = drivers.haptics;
    if ('onPulse' in haptics) {
      (haptics as FallbackHapticDriver).onPulse = (kind: PulseKind) => {
        if (isCanvasLocked()) return;
        const cursor = pendingCursor.current ?? {
          x: viewportRef.current.canvasWidth / 2,
          y: viewportRef.current.canvasHeight / 2,
        };
        setPulse({ kind, x: cursor.x, y: cursor.y });
        if (pulseTimer.current !== null) clearTimeout(pulseTimer.current);
        pulseTimer.current = setTimeout(() => {
          setPulse(null);
          pulseTimer.current = null;
        }, 120);
      };
    }
    return () => {
      if ('onPulse' in haptics) {
        (haptics as FallbackHapticDriver).onPulse = undefined;
      }
      if (pulseTimer.current !== null) {
        clearTimeout(pulseTimer.current);
        pulseTimer.current = null;
      }
    };
  }, [drivers.haptics, isCanvasLocked]);

  // Initial load & resize wiring
  useEffect(() => {
    activeRef.current = true;
    leavingRef.current = false;
    // Per-run flag: StrictMode runs this effect twice, and the first run's load must not continue.
    let loadLive = true;
    headingRef.current?.focus();
    updateDimensions();

    const handleResize = (): void => updateDimensions();
    const handleScroll = (): void => {
      canvasRectCache.current.update(canvasRef.current);
    };
    const handleVisibilityChange = (): void => {
      if (typeof document !== 'undefined' && document.hidden) {
        stopAllFeedback();
        scheduleDraw(viewportRef.current, null);
      }
    };
    const handleBlur = (): void => {
      stopAllFeedback();
      scheduleDraw(viewportRef.current, null);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleResize);
      window.addEventListener('orientationchange', handleResize);
      window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
      window.addEventListener('blur', handleBlur);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    let observer: ResizeObserver | null = null;
    const observed = canvasRef.current?.parentElement ?? null;
    if (typeof ResizeObserver !== 'undefined' && observed) {
      observer = new ResizeObserver(() => updateDimensions());
      observer.observe(observed);
    }

    // Load saved diagrams + prune stale box entries
    void (async () => {
      let result: Awaited<ReturnType<typeof drivers.diagramStore.list>>;
      try {
        result = await drivers.diagramStore.list();
      } catch {
        result = { ok: false, error: 'list failed' };
      }
      if (!loadLive || !activeRef.current || leavingRef.current) return;
      if (!result.ok) {
        setPhase('error');
        say(t('revise.errorLoad'));
        return;
      }

      const diagrams = result.value;
      diagramsRef.current = diagrams;
      const store = getReviseStore();
      const loaded = store.load();
      const pruned = pruneReviseState(loaded, diagrams);
      if (Object.keys(pruned.boxes).length !== Object.keys(loaded.boxes).length) {
        store.save(pruned);
      }
      reviseStateRef.current = pruned;

      if (diagrams.length === 0) {
        setPhase('empty-saved');
        say(t('revise.emptySaved'));
        return;
      }

      const quizzable = diagrams.filter((d) => makeQuestions(d.scene).length > 0);
      if (quizzable.length === 0) {
        setPhase('empty-quizzable');
        say(t('revise.noneQuizzable'));
        return;
      }

      const due = pickDue(diagrams, pruned, getNow());
      if (due === null) {
        setPhase('nothing-due');
        say(t('revise.nothingDue'));
        return;
      }

      const q = pickQuestionForDiagram(due, pruned, 0);
      if (!q) {
        setPhase('empty-quizzable');
        say(t('revise.noneQuizzable'));
        return;
      }
      practiceModeRef.current = false;
      startQuestion(due, q);
    })();

    return () => {
      loadLive = false;
      activeRef.current = false;
      // Leaving by any route (system Back, TalkBack Back) must also stop speech in progress.
      stopAllSoundAndSpeech();
      if (rafId.current !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId.current);
        rafId.current = null;
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleResize);
        window.removeEventListener('orientationchange', handleResize);
        window.removeEventListener('scroll', handleScroll, true);
        window.removeEventListener('blur', handleBlur);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      observer?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleExit = useCallback((): void => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    stopAllSoundAndSpeech();
    try {
      drivers.audio.playEarcon?.('back');
    } catch {
      // ignore
    }
    try {
      drivers.speech.speak(t('revise.stopped'), LANG_BCP47[langRef.current] ?? 'en-IN');
    } catch {
      // ignore
    }
    leaveReviseEntry();
    onBackRef.current();
  }, [drivers.audio, drivers.speech, stopAllSoundAndSpeech]);

  const applyCanvasMove = useCallback(
    (coords: ScreenPoint, now: number, isNewHold: boolean, isStillness: boolean): void => {
      const diagram = currentDiagramRef.current;
      const question = currentQuestionRef.current;
      if (!diagram || !question) return;
      if (isCanvasLocked()) return;
      if (phaseRef.current !== 'question' && phaseRef.current !== 'feedback') return;

      const view = viewportRef.current;
      const norm = toNorm(coords, view);
      const lang = LANG_BCP47[langRef.current] ?? 'en-IN';

      if (isNewHold) {
        const cx = view.canvasWidth / 2;
        const cy = view.canvasHeight / 2;
        const distFromCentre = Math.hypot(coords.x - cx, coords.y - cy);
        const centreResult = checkCentreTick(distFromCentre, centreTickState.current, false, true);
        centreTickState.current = centreResult.nextState;
        if (centreResult.tick) {
          drivers.haptics.vibrate(CENTRE_TICK_MS);
        }
      }

      const heldMs = getHeldMs(stickyHoldRef.current, prevTargetRef.current, now);
      const moveResult = processPointerMove(
        diagram.scene,
        coords,
        view,
        now,
        engineState.current,
        centreTickState.current,
        axisState.current,
        DEFAULT_RADII,
        DEFAULT_HAPTICS,
        proximityState.current,
        DEFAULT_PROXIMITY,
        heartbeatState.current,
        cornerHeartbeatSettingRef.current ? DEFAULT_HEARTBEAT : null,
        pageEdgeState.current,
        {
          enabled: stickyLineSettingRef.current,
          prevTarget: prevTargetRef.current,
          heldMs,
          stickyRadiusPx: STICKY_RADIUS_PX,
        },
      );

      engineState.current = moveResult.nextEngineState;
      heartbeatState.current = moveResult.heartbeatState;
      centreTickState.current = moveResult.centreCheck.nextState;
      axisState.current = moveResult.nextAxisState;
      pageEdgeState.current = moveResult.pageEdge.nextState;
      proximityState.current = moveResult.proximityState;

      if (!isStillness && moveResult.centreCheck.tick) {
        drivers.haptics.vibrate(CENTRE_TICK_MS);
      }

      // Run ONLY vibration and tone effects — NEVER speak labels or values in question mode.
      runEffects(nonSpeechEffects(moveResult.effects), drivers, lang);

      if (findingSoundSettingRef.current) {
        runProximityEffects(moveResult.proximityEffects, drivers);
      }

      const engineEmittedToneNullForVertex =
        moveResult.target.kind === 'vertex' &&
        moveResult.effects.some((e) => e.kind === 'tone' && e.hz === null);

      if (graphScanSettingRef.current && !engineEmittedToneNullForVertex) {
        const scan = scanTone(diagram.scene, moveResult.target, moveResult.xNorm, moveResult.yNorm);
        if (scan !== null) {
          drivers.audio.setTone(scan.hz, scan.level);
        } else if (
          !(moveResult.target.kind === 'line' && moveResult.target.elementKind === 'polyline') &&
          moveResult.target.kind !== 'bar'
        ) {
          drivers.audio.setTone(null);
        }
      }

      if (phaseRef.current === 'question') {
        const felt = toTouchedTarget(moveResult.target, norm);
        if (felt !== null) {
          lastFeltTargetRef.current = felt;
        }
      } else if (phaseRef.current === 'feedback') {
        const hitAnswer = isTargetHit(question, moveResult.target, norm);
        if (hitAnswer && !announcedCorrectFeelRef.current) {
          announcedCorrectFeelRef.current = true;
          try {
            drivers.audio.playEarcon?.('success');
          } catch {
            // ignore
          }
          // say() also writes the status line, so the message reaches screen readers without speech.
          say(t('revise.hereItIs'));
        } else if (!hitAnswer) {
          announcedCorrectFeelRef.current = false;
        }
      }

      stickyHoldRef.current = updateStickyHoldState(stickyHoldRef.current, moveResult.target, now);
      prevTargetRef.current = moveResult.target;
      scheduleDraw(view, coords);
    },
    [drivers, isCanvasLocked, say, scheduleDraw],
  );

  if (!keepAliveTimer.current) {
    keepAliveTimer.current = createHoldKeepAliveTimer({
      shouldRun: () =>
        !leavingRef.current &&
        !isCanvasLocked() &&
        primaryPointerId.current !== null &&
        (phaseRef.current === 'question' || phaseRef.current === 'feedback'),
      onTick: (coords, now) => {
        applyCanvasMove(coords, now, false, true);
      },
    });
  }

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>): void => {
    if (leavingRef.current || isCanvasLocked()) return;
    if (phaseRef.current !== 'question' && phaseRef.current !== 'feedback') return;
    try {
      drivers.audio.unlock();
    } catch {
      // ignore
    }
    findingSoundSettingRef.current = getStoredFindingSoundSetting();
    graphScanSettingRef.current = getStoredGraphScanSetting();
    stickyLineSettingRef.current = getStoredStickyLineSetting();
    cornerHeartbeatSettingRef.current = getStoredCornerHeartbeatSetting();

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore invalid pointer capture (TalkBack pass-through)
    }

    updateDimensions();
    const coords = canvasRectCache.current.getCoords(e.clientX, e.clientY, canvasRef.current);
    pendingCursor.current = coords;
    const now = performance.now();

    activePointers.current.set(e.pointerId, {
      start: { x: coords.x, y: coords.y, t: now },
      current: { x: coords.x, y: coords.y, t: now },
    });

    primaryPointerId.current = selfHealPrimaryPointer(
      primaryPointerId.current,
      activePointers.current,
    );
    if (primaryPointerId.current !== null) return;
    primaryPointerId.current = e.pointerId;

    engineState.current = initialState();
    heartbeatState.current = initialHeartbeatState();
    centreTickState.current = rearmCentreTick(centreTickState.current);
    prevTargetRef.current = { kind: 'none' };
    stickyHoldRef.current = resetStickyHoldOnLift();

    const diagram = currentDiagramRef.current;
    const norm = toNorm(coords, viewportRef.current);
    axisState.current = seedAxisState(norm, diagram?.scene.axes);
    pageEdgeState.current = initialPageEdgeState();

    applyCanvasMove(coords, now, true, false);
    keepAliveTimer.current?.start(coords, now);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>): void => {
    if (leavingRef.current || isCanvasLocked()) return;
    if (phaseRef.current !== 'question' && phaseRef.current !== 'feedback') return;
    const coords = canvasRectCache.current.getCoords(e.clientX, e.clientY, canvasRef.current);
    const now = performance.now();

    const ptr = activePointers.current.get(e.pointerId);
    if (ptr) {
      ptr.current = { x: coords.x, y: coords.y, t: now };
    }

    if (activePointers.current.size >= 2) {
      const entries = Array.from(activePointers.current.values());
      if (entries[0] && entries[1] && checkTwoFingerSwipeDown(entries[0], entries[1])) {
        handleExit();
        return;
      }
    }

    if (e.pointerId !== primaryPointerId.current) return;
    applyCanvasMove(coords, now, false, false);
    keepAliveTimer.current?.update(coords, now);
  };

  const handlePointerLift = (e: PointerEvent<HTMLCanvasElement>): void => {
    if (isCanvasLocked()) return;
    const now = performance.now();
    const isPrimaryLift = e.pointerId === primaryPointerId.current;
    const { promotedPointerId, promotedCoords } = promoteOldestPointer(
      activePointers.current,
      e.pointerId,
      primaryPointerId.current,
    );

    if (!isPrimaryLift) return;
    keepAliveTimer.current?.stop();

    if (promotedPointerId !== null && promotedCoords !== null) {
      primaryPointerId.current = promotedPointerId;
      const liftRes = step(engineState.current, { kind: 'lift', t: now });
      runEffects(nonSpeechEffects(liftRes.effects), drivers);
      sendProximityLift(now);

      engineState.current = initialState();
      prevTargetRef.current = { kind: 'none' };
      stickyHoldRef.current = resetStickyHoldOnLift();
      pageEdgeState.current = initialPageEdgeState();
      heartbeatState.current = initialHeartbeatState();
      const norm = toNorm(promotedCoords, viewportRef.current);
      axisState.current = seedAxisState(norm, currentDiagramRef.current?.scene.axes);

      applyCanvasMove(promotedCoords, now, false, false);
      keepAliveTimer.current?.start(promotedCoords, now);
    } else {
      primaryPointerId.current = null;
      axisState.current = initialAxisState();
      pageEdgeState.current = initialPageEdgeState();
      prevTargetRef.current = { kind: 'none' };
      stickyHoldRef.current = resetStickyHoldOnLift();
      heartbeatState.current = initialHeartbeatState();
      const { state, effects } = step(engineState.current, { kind: 'lift', t: now });
      engineState.current = state;
      runEffects(nonSpeechEffects(effects), drivers);
      sendProximityLift(now);
      scheduleDraw(viewportRef.current, null);
    }
  };

  const finishAnswerFeedback = useCallback(
    (diagram: SavedDiagram, question: ReviseQuestion, isRight: boolean): void => {
      const nextState = recordAnswer(
        reviseStateRef.current,
        diagram.id,
        isRight,
        getNow(),
        diagramsRef.current,
      );
      reviseStateRef.current = nextState;
      getReviseStore().save(nextState);

      announcedCorrectFeelRef.current = false;
      phaseRef.current = 'feedback';
      setPhase('feedback');
      redrawBlankScene(diagram.scene);

      try {
        drivers.audio.playEarcon?.(isRight ? 'success' : 'error');
      } catch {
        // ignore
      }

      if (isRight) {
        const hint = isChoiceQuestion(question) ? t('revise.feelAnswerHint') : t('revise.nextHint');
        say(joinAnnouncements([t('revise.right'), hint]));
      } else {
        const answerDesc = describeCorrectAnswer(question, diagram.scene);
        say(joinAnnouncements([answerDesc, t('revise.feelAnswerHint')]));
      }

      setTimeout(() => {
        nextBtnRef.current?.focus();
      }, 0);
    },
    [drivers.audio, getNow, redrawBlankScene, say],
  );

  const handleChoiceAnswer = useCallback(
    (choiceId: string): void => {
      if (leavingRef.current || phaseRef.current !== 'question') return;
      const diagram = currentDiagramRef.current;
      const question = currentQuestionRef.current;
      if (!diagram || !question || !isChoiceQuestion(question)) return;

      stopAllFeedback();
      const isRight = gradeChoice(question, choiceId);
      finishAnswerFeedback(diagram, question, isRight);
    },
    [finishAnswerFeedback, stopAllFeedback],
  );

  const handleSubmitAnswer = useCallback((): void => {
    if (leavingRef.current || phaseRef.current !== 'question') return;
    const diagram = currentDiagramRef.current;
    const question = currentQuestionRef.current;
    if (!diagram || !question || isChoiceQuestion(question)) return;

    stopAllFeedback();

    const felt = lastFeltTargetRef.current;
    if (felt === null) {
      say(t('revise.nothingFelt'));
      return;
    }

    const isRight = grade(question, felt);
    finishAnswerFeedback(diagram, question, isRight);
  }, [finishAnswerFeedback, say, stopAllFeedback]);

  const handleRepeatQuestion = useCallback((): void => {
    if (leavingRef.current || phaseRef.current !== 'question') return;
    const question = currentQuestionRef.current;
    const diagram = currentDiagramRef.current;
    if (!question || !diagram) return;
    const title = savedKindName(diagram.scene, langRef.current);
    say(joinAnnouncements([tf('revise.diagramLabel', { title }), questionPromptText(question)]));
  }, [say]);

  const handleNext = useCallback((): void => {
    if (leavingRef.current || phaseRef.current !== 'feedback') return;
    stopAllFeedback();

    if (practiceModeRef.current) {
      const queue = practiceQueueRef.current;
      if (queue.length === 0) {
        setPhase('empty-quizzable');
        say(t('revise.noneQuizzable'));
        return;
      }
      const nextIdx = (practiceIndexRef.current + 1) % queue.length;
      if (nextIdx === 0) {
        practiceRoundRef.current += 1;
      }
      practiceIndexRef.current = nextIdx;
      const nextDiagram = queue[nextIdx]!;
      const q = pickPracticeQuestion(nextDiagram, practiceRoundRef.current);
      if (q) {
        startQuestion(nextDiagram, q);
        setTimeout(() => {
          if (isChoiceQuestion(q)) {
            firstChoiceBtnRef.current?.focus();
          } else {
            canvasRef.current?.focus();
          }
        }, 0);
      }
      return;
    }

    const nextDue = pickDue(diagramsRef.current, reviseStateRef.current, getNow());
    if (nextDue === null) {
      currentDiagramRef.current = null;
      currentQuestionRef.current = null;
      setCurrentDiagram(null);
      setCurrentQuestion(null);
      phaseRef.current = 'done';
      setPhase('done');
      redrawBlankScene(null);
      say(t('revise.sessionDone'));
      setTimeout(() => practiceBtnRef.current?.focus(), 0);
      return;
    }

    const q = pickQuestionForDiagram(nextDue, reviseStateRef.current, 0);
    if (!q) {
      phaseRef.current = 'done';
      setPhase('done');
      say(t('revise.sessionDone'));
      return;
    }
    startQuestion(nextDue, q);
    setTimeout(() => {
      if (isChoiceQuestion(q)) {
        firstChoiceBtnRef.current?.focus();
      } else {
        canvasRef.current?.focus();
      }
    }, 0);
  }, [getNow, redrawBlankScene, say, startQuestion, stopAllFeedback]);

  const handlePracticeAnyway = useCallback((): void => {
    if (leavingRef.current) return;
    stopAllFeedback();
    const queue = listPracticeDiagrams(diagramsRef.current, reviseStateRef.current);
    if (queue.length === 0) {
      setPhase('empty-quizzable');
      say(t('revise.noneQuizzable'));
      return;
    }
    practiceModeRef.current = true;
    practiceQueueRef.current = queue;
    practiceIndexRef.current = 0;
    practiceRoundRef.current = 0;
    const first = queue[0]!;
    const q = pickPracticeQuestion(first, 0);
    if (!q) {
      setPhase('empty-quizzable');
      say(t('revise.noneQuizzable'));
      return;
    }
    startQuestion(first, q);
    setTimeout(() => {
      if (isChoiceQuestion(q)) {
        firstChoiceBtnRef.current?.focus();
      } else {
        canvasRef.current?.focus();
      }
    }, 0);
  }, [say, startQuestion, stopAllFeedback]);

  const submitTap = useTouchTap(handleSubmitAnswer);
  const repeatTap = useTouchTap(handleRepeatQuestion);
  const nextTap = useTouchTap(handleNext);
  const stopTap = useTouchTap(handleExit);
  const practiceTap = useTouchTap(handlePracticeAnyway);

  const choiceQuestion = phase === 'question' && isChoiceQuestion(currentQuestion);
  const canvasInteractive = (phase === 'question' && !choiceQuestion) || phase === 'feedback';

  return (
    <main
      className="gt-revise"
      data-testid="revise-root"
      data-phase={phase}
      data-mode={currentQuestion?.mode ?? 'none'}
    >
      <SpookyScene />
      <header className="gt-revise__header gt-topbar">
        {/* Decorative: Revise has no Home destination, and the mark must not claim one. */}
        <HomeLogo />
        <h1 className="gt-revise__heading gt-topbar__title" tabIndex={-1} ref={headingRef}>
          {t('revise.heading')}
        </h1>
        <AccessibleButton
          data-testid="revise-back"
          className="gt-revise__back gt-control gt-topbar__back"
          aria-label={t('revise.back')}
          onClick={handleExit}
        >
          <BackChevron />
          {t('revise.back')}
        </AccessibleButton>
      </header>

      <div className="gt-revise__status-card">
        <StatusText className="gt-revise__status" spoken={drivers.speech.canSpeak}>
          {statusMessage}
        </StatusText>
      </div>

      <div className="gt-revise__canvas-container gt-lab-specimen-table" data-lab-specimen-table="true">
        {pulse && (
          <div
            className={`gt-explore__pulse-ring gt-explore__pulse-ring--${pulse.kind}`}
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: `${pulse.x}px`,
              top: `${pulse.y}px`,
              pointerEvents: 'none',
              transform: 'translate(-50%, -50%)',
            }}
          >
            <span className="gt-explore__ring gt-explore__ring--outer" aria-hidden="true" />
            {pulse.kind === 'corner' && (
              <span className="gt-explore__ring gt-explore__ring--inner" aria-hidden="true" />
            )}
          </div>
        )}
        <canvas
          ref={canvasRef}
          data-testid="revise-canvas"
          className={`gt-revise__canvas${canvasInteractive ? '' : ' gt-revise__canvas--locked'}`}
          tabIndex={canvasInteractive ? 0 : -1}
          role="img"
          aria-hidden={canvasInteractive ? undefined : true}
          aria-label={
            shouldSuppressCanvasAriaLabel(drivers.speech.canSpeak, true)
              ? undefined
              : t('revise.canvasLabel')
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerLift}
          onPointerCancel={handlePointerLift}
          onLostPointerCapture={handlePointerLift}
        />
        {!canvasInteractive && (
          choiceQuestion && currentQuestion?.choices ? (
            <div className="gt-revise__overlay gt-revise__overlay--choices" data-testid="revise-overlay">
              <div className="gt-revise__choices-inner">
                <p className="gt-revise__overlay-prompt" aria-hidden="true">
                  {questionPromptText(currentQuestion)}
                </p>
                <div
                  className="gt-revise__choices"
                  role="group"
                  aria-label={t('revise.choicesLabel')}
                  data-testid="revise-choices"
                >
                  {currentQuestion.choices.map((choice, idx) => (
                    <AccessibleButton
                      key={choice.id}
                      ref={idx === 0 ? firstChoiceBtnRef : undefined}
                      data-testid={`revise-choice-${choice.id}`}
                      className="gt-revise__choice-btn"
                      aria-label={choice.label}
                      onClick={() => handleChoiceAnswer(choice.id)}
                    >
                      {choice.label}
                    </AccessibleButton>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="gt-revise__overlay" data-testid="revise-overlay">
              <Mascot className="gt-revise__mascot" size={88} />
              <p className="gt-revise__overlay-text" aria-hidden="true">{statusMessage}</p>
            </div>
          )
        )}
      </div>

      <footer className="gt-revise__footer">
        {phase === 'question' && (
          <>
            {!choiceQuestion && (
              <AccessibleButton
                ref={submitBtnRef}
                data-testid="revise-submit"
                className="gt-revise__btn gt-revise__btn--primary"
                aria-label={t('revise.submitAnswer')}
                onPointerDown={submitTap.onPointerDown}
                onPointerUp={submitTap.onPointerUp}
                onPointerCancel={submitTap.onPointerCancel}
                onClick={submitTap.onClick}
              >
                {t('revise.submitAnswer')}
              </AccessibleButton>
            )}
            <AccessibleButton
              data-testid="revise-repeat"
              className="gt-revise__btn"
              aria-label={t('revise.repeat')}
              onPointerDown={repeatTap.onPointerDown}
              onPointerUp={repeatTap.onPointerUp}
              onPointerCancel={repeatTap.onPointerCancel}
              onClick={repeatTap.onClick}
            >
              {t('revise.repeat')}
            </AccessibleButton>
            <AccessibleButton
              data-testid="revise-stop"
              className="gt-revise__btn gt-revise__btn--stop"
              aria-label={t('revise.stop')}
              onPointerDown={stopTap.onPointerDown}
              onPointerUp={stopTap.onPointerUp}
              onPointerCancel={stopTap.onPointerCancel}
              onClick={stopTap.onClick}
            >
              {t('revise.stop')}
            </AccessibleButton>
          </>
        )}

        {phase === 'feedback' && (
          <>
            <AccessibleButton
              ref={nextBtnRef}
              data-testid="revise-next"
              className="gt-revise__btn gt-revise__btn--primary"
              aria-label={t('revise.next')}
              onPointerDown={nextTap.onPointerDown}
              onPointerUp={nextTap.onPointerUp}
              onPointerCancel={nextTap.onPointerCancel}
              onClick={nextTap.onClick}
            >
              {t('revise.next')}
            </AccessibleButton>
            <AccessibleButton
              data-testid="revise-stop"
              className="gt-revise__btn gt-revise__btn--stop"
              aria-label={t('revise.stop')}
              onPointerDown={stopTap.onPointerDown}
              onPointerUp={stopTap.onPointerUp}
              onPointerCancel={stopTap.onPointerCancel}
              onClick={stopTap.onClick}
            >
              {t('revise.stop')}
            </AccessibleButton>
          </>
        )}

        {(phase === 'nothing-due' || phase === 'done') && (
          <>
            <AccessibleButton
              ref={practiceBtnRef}
              data-testid="revise-practice-anyway"
              className="gt-revise__btn gt-revise__btn--primary"
              aria-label={t('revise.practiceAnyway')}
              onPointerDown={practiceTap.onPointerDown}
              onPointerUp={practiceTap.onPointerUp}
              onPointerCancel={practiceTap.onPointerCancel}
              onClick={practiceTap.onClick}
            >
              {t('revise.practiceAnyway')}
            </AccessibleButton>
            <AccessibleButton
              data-testid="revise-stop"
              className="gt-revise__btn gt-revise__btn--stop"
              aria-label={t('revise.stop')}
              onPointerDown={stopTap.onPointerDown}
              onPointerUp={stopTap.onPointerUp}
              onPointerCancel={stopTap.onPointerCancel}
              onClick={stopTap.onClick}
            >
              {t('revise.stop')}
            </AccessibleButton>
          </>
        )}

        {(phase === 'loading' ||
          phase === 'error' ||
          phase === 'empty-saved' ||
          phase === 'empty-quizzable') && (
          <AccessibleButton
            data-testid="revise-stop"
            className="gt-revise__btn gt-revise__btn--stop"
            aria-label={t('revise.stop')}
            onPointerDown={stopTap.onPointerDown}
            onPointerUp={stopTap.onPointerUp}
            onPointerCancel={stopTap.onPointerCancel}
            onClick={stopTap.onClick}
          >
            {t('revise.stop')}
          </AccessibleButton>
        )}
      </footer>
    </main>
  );
}
