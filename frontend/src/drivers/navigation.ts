/**
 * Browser navigation driver: manages history entries for the Android Back gesture
 * and TalkBack back navigation across primary and secondary screens.
 *
 * Browser APIs (history.pushState, history.replaceState, window.addEventListener('popstate'))
 * live here per tech.md (browser APIs only in drivers/).
 */
import { parseResultHash, parseShareHash } from './hashRoute';

export interface NavigationDriver {
  pushExploreEntry(): void;
  leaveExploreEntry(): void;
  onBack(handler: () => void): () => void;
  pushSavedEntry(): void;
  leaveSavedEntry(): void;
  onSavedBack(handler: () => void): () => void;
  pushCorrectEntry(): void;
  leaveCorrectEntry(): void;
  leaveCorrectAndExploreEntries(): void;
  onCorrectBack(handler: () => void): () => void;
  replaceSavedEntry(): void;
  pushCaptureEntry(): void;
  leaveCaptureEntry(): void;
  onCaptureBack(handler: () => void): () => void;
  replaceSavedEntryWithExplore(): void;
  pushReviseEntry(): void;
  leaveReviseEntry(): void;
  onReviseBack(handler: () => void): () => void;
  leaveBuildEntry(): void;
  leaveExploreAndBuildEntries(): void;
  leaveTeachAndExploreEntries(): void;
}

let explorePushed = false;
let savedPushed = false;
let revisePushed = false;
let correctPushed = false;
let capturePushed = false;
let sheetBackHandler: (() => void) | null = null;

let suppressNextPop = false;
let suppressTimer: ReturnType<typeof setTimeout> | null = null;
/** If history.back() never yields a popstate, stop swallowing real Back presses. */
const SUPPRESS_POP_TIMEOUT_MS = 500;

function clearSuppression(): void {
  suppressNextPop = false;
  if (suppressTimer !== null) {
    clearTimeout(suppressTimer);
    suppressTimer = null;
  }
}

function armSuppression(): void {
  suppressNextPop = true;
  if (suppressTimer !== null) {
    clearTimeout(suppressTimer);
  }
  suppressTimer = setTimeout(clearSuppression, SUPPRESS_POP_TIMEOUT_MS);
}

/**
 * Pushes a history entry marked with `{ screen: 'explore' }`.
 * Guarded against double effect runs in React StrictMode.
 */
export function pushExploreEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    if (explorePushed || window.history.state?.screen === 'explore') {
      explorePushed = true;
      return;
    }
    window.history.pushState({ screen: 'explore' }, '', window.location.href);
    explorePushed = true;
  }
}

/**
 * Pops the explore history entry when leaving Explore by a UI action
 * (on-screen Back button or two-finger swipe down).
 * Calls `history.back()` once, guarded so the resulting popstate is not
 * treated as a second exit.
 */
export function leaveExploreEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    if (explorePushed) {
      explorePushed = false;
      armSuppression();
      window.history.back();
    }
  }
}

/**
 * Listens for back navigation away from Explore.
 * Ignores suppressed pops (from leaveExploreEntry) and forward/hash popstates.
 */
export function onBack(handler: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => undefined;
  }
  const listener = (event: PopStateEvent): void => {
    if (suppressNextPop) {
      clearSuppression();
      return;
    }
    if (sheetBackHandler !== null) {
      const onSheetBack = sheetBackHandler;
      sheetBackHandler = null;
      onSheetBack();
      return;
    }
    // Ignore forward navigation into Explore or internal state where screen is still explore
    if (event.state?.screen === 'explore') {
      return;
    }
    explorePushed = false;
    // Opening a `#s=` or `#r=` link in this tab also fires popstate. App and Root own those routes;
    // treating it as Back would clear the hash and lose the new link.
    const hash = window.location?.hash ?? '';
    if (parseShareHash(hash) !== null || parseResultHash(hash) !== null) return;
    handler();
  };
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('popstate', listener);
  };
}

/** True when the current history entry was made by one of our screens (it survives a reload). */
export function hasScreenEntry(): boolean {
  return typeof window !== 'undefined' && typeof window.history?.state?.screen === 'string';
}

/** Back on a share gate restored by a reload. Ignores navigations to another hash route. */
export function onRestoredGateBack(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const listener = (): void => {
    if ((window.location?.hash ?? '') === '') handler();
  };
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}

/**
 * Pushes a history entry marked with `{ screen: 'saved' }`.
 * Guarded against double effect runs in React StrictMode.
 */
export function pushSavedEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    if (savedPushed || window.history.state?.screen === 'saved') {
      savedPushed = true;
      return;
    }
    window.history.pushState({ screen: 'saved' }, '', window.location.href);
    savedPushed = true;
  }
}

/**
 * Pops the saved history entry when leaving SavedDiagrams by an on-screen UI action.
 */
export function leaveSavedEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    if (savedPushed) {
      savedPushed = false;
      armSuppression();
      window.history.back();
    }
  }
}

/**
 * Listens for back navigation away from SavedDiagrams (system Back or TalkBack gesture).
 */
export function onSavedBack(handler: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => undefined;
  }
  const listener = (event: PopStateEvent): void => {
    if (suppressNextPop) {
      clearSuppression();
      return;
    }
    if (event.state?.screen === 'saved') {
      return;
    }
    savedPushed = false;
    handler();
  };
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('popstate', listener);
  };
}

/**
 * When opening a diagram directly from Saved, replace the `{ screen: 'saved' }` entry
 * with `{ screen: 'capture' }` so that Back from the newly opened Explore screen returns
 * directly to Capture.
 */
export function replaceSavedEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    savedPushed = false;
    window.history.replaceState({ screen: 'capture' }, '', window.location.href);
  }
}

/**
 * Pushes a history entry marked with `{ screen: 'revise' }`.
 * Guarded against double effect runs in React StrictMode.
 */
export function pushReviseEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    if (revisePushed || window.history.state?.screen === 'revise') {
      revisePushed = true;
      return;
    }
    window.history.pushState({ screen: 'revise' }, '', window.location.href);
    revisePushed = true;
  }
}

/**
 * Pops the revise history entry when leaving Revise by an on-screen UI action.
 */
export function leaveReviseEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    if (revisePushed) {
      revisePushed = false;
      armSuppression();
      window.history.back();
    }
  }
}

/**
 * Listens for back navigation away from Revise back to SavedDiagrams.
 */
export function onReviseBack(handler: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => undefined;
  }
  const listener = (event: PopStateEvent): void => {
    if (suppressNextPop) {
      clearSuppression();
      return;
    }
    if (event.state?.screen === 'revise') {
      return;
    }
    revisePushed = false;
    handler();
  };
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('popstate', listener);
  };
}

/**
 * Pushes a history entry marked with `{ screen: 'correct' }`.
 * Guarded against double effect runs in React StrictMode.
 */
export function pushCorrectEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    if (correctPushed || window.history.state?.screen === 'correct') {
      correctPushed = true;
      return;
    }
    window.history.pushState({ screen: 'correct' }, '', window.location.href);
    correctPushed = true;
  }
}

/**
 * Pops the correct history entry when leaving Teacher Correction mode by a UI action
 * (Save or Cancel button).
 */
export function leaveCorrectEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    if (correctPushed) {
      correctPushed = false;
      armSuppression();
      window.history.back();
    }
  }
}

/** T124: Home from Correct pops both the correct and the explore entries with one suppressed popstate. */
export function leaveCorrectAndExploreEntries(): void {
  if (typeof window === 'undefined' || !window.history) return;
  const wasPushed = correctPushed;
  correctPushed = false;
  explorePushed = false;
  if (wasPushed && window.history.state?.screen === 'correct') {
    armSuppression();
    window.history.go(-2);
  }
}

/**
 * Listens for back navigation away from Teacher Correct mode back to Explore
 * (system Back or TalkBack gesture).
 */
export function onCorrectBack(handler: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => undefined;
  }
  const listener = (event: PopStateEvent): void => {
    if (suppressNextPop) {
      clearSuppression();
      return;
    }
    if (event.state?.screen === 'correct') {
      return;
    }
    correctPushed = false;
    handler();
  };
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('popstate', listener);
  };
}

/** Pushes `{ screen: 'capture' }` so system Back on Capture returns to Start (T113). StrictMode-safe. */
export function pushCaptureEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    // A reload with the camera, explore, or another screen open leaves its entry behind:
    // make it Capture's, or it swallows a Back.
    const leftover = window.history.state?.screen;
    if (!capturePushed && typeof leftover === 'string' && leftover !== 'capture') {
      window.history.replaceState({ screen: 'capture' }, '', window.location.href);
    }
    if (capturePushed || window.history.state?.screen === 'capture') {
      capturePushed = true;
      return;
    }
    window.history.pushState({ screen: 'capture' }, '', window.location.href);
    capturePushed = true;
  }
}

/** Pops the capture entry when Capture is left for Start by an on-screen action (Replay intro). */
export function leaveCaptureEntry(): void {
  if (typeof window !== 'undefined' && window.history) {
    if (capturePushed && window.history.state?.screen === 'capture') {
      armSuppression();
      window.history.back();
    }
    capturePushed = false;
  }
}

/** Back handler for the in-app camera entry, or null when the camera is closed. */
let cameraBackHandler: (() => void) | null = null;

/**
 * Pushes a history entry for the in-app camera. System Back then closes the camera
 * (via `onBack`) instead of leaving Capture.
 */
export function pushCameraEntry(onBack: () => void): void {
  if (typeof window === 'undefined' || !window.history || cameraBackHandler !== null) return;
  window.history.pushState({ screen: 'camera' }, '', window.location.href);
  cameraBackHandler = onBack;
}

/**
 * Pops the camera entry after the camera closes by an on-screen action. No-op if Back already did.
 * When hidden (backgrounded), replaces the entry in place instead of calling `history.back()`,
 * because a deferred `popstate` on resume can arrive after suppression expires and leave Capture.
 */
export function leaveCameraEntry(): void {
  if (typeof window === 'undefined' || !window.history || cameraBackHandler === null) return;
  cameraBackHandler = null;
  if (typeof document !== 'undefined' && (document.visibilityState === 'hidden' || document.hidden)) {
    if (window.history.state?.screen === 'camera') {
      window.history.replaceState({ screen: 'capture' }, '', window.location.href);
    }
    return;
  }
  armSuppression();
  window.history.back();
}

/**
 * System / TalkBack Back while on Capture. Ignores: our own suppressed pops, hash navigations
 * (`#/teach`, `#s=`, `#/debug` fire popstate in Chrome; App's hash effect owns them), and
 * forward moves into another screen's entry.
 */
export function onCaptureBack(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const listener = (event: PopStateEvent): void => {
    if (suppressNextPop) {
      clearSuppression();
      return;
    }
    const hash = window.location?.hash ?? '';
    if (hash !== '' && hash !== '#') return;
    if (cameraBackHandler !== null) {
      const onCameraBack = cameraBackHandler;
      cameraBackHandler = null;
      onCameraBack();
      return;
    }
    if (sheetBackHandler !== null) {
      const onSheetBack = sheetBackHandler;
      sheetBackHandler = null;
      onSheetBack();
      return;
    }
    if (typeof document !== 'undefined') {
      const openLabDialog = document.querySelector<HTMLElement>('.gt-lab-settings [role="dialog"]');
      if (openLabDialog) {
        // Capture renders LabSettings directly; restore the popped capture entry and close the sheet.
        capturePushed = false;
        pushCaptureEntry();
        const closeBtn = document.querySelector<HTMLButtonElement>('.gt-lab-settings__close');
        if (closeBtn) {
          closeBtn.click();
        } else {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        }
        return;
      }
    }
    const screen = event.state?.screen;
    if (typeof screen === 'string' && screen !== 'capture') return;
    capturePushed = false;
    handler();
  };
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}

/**
 * Opening a diagram from Saved: turn the saved entry into the Explore entry, so the stack stays
 * [launch, capture, explore] with no duplicate capture entry. Explore's pushExploreEntry sees
 * state 'explore' and does not push again. (replaceSavedEntry is kept for its existing tests.)
 */
export function replaceSavedEntryWithExplore(): void {
  if (typeof window !== 'undefined' && window.history) {
    savedPushed = false;
    window.history.replaceState({ screen: 'explore' }, '', window.location.href);
  }
}

/** Pops the Build entry when Build is left by its on-screen Back (T113: no stale entry above Capture). */
export function leaveBuildEntry(): void {
  if (typeof window !== 'undefined' && window.history && window.history.state?.screen === 'build') {
    armSuppression();
    window.history.back();
  }
}

/**
 * Pops both Explore and Build history entries when leaving Build Feel via the Home logo (T121).
 * Resets explorePushed first and arms one popstate suppression before calling history.go(-2).
 */
export function leaveExploreAndBuildEntries(): void {
  if (explorePushed) {
    explorePushed = false;
  }
  if (typeof window !== 'undefined' && window.history && window.history.state?.screen === 'explore') {
    armSuppression();
    window.history.go(-2);
  }
}

/**
 * Pops Teach's hash entry (and Explore's entry when Teach was opened from Explore)
 * so Home from Teach lands directly on Capture's history entry with no dead Back press.
 */
export function leaveTeachAndExploreEntries(): void {
  if (typeof window === 'undefined' || !window.history) return;
  const wasExplore = explorePushed;
  explorePushed = false;
  if (wasExplore) {
    armSuppression();
    if (typeof window.history.go === 'function') {
      window.history.go(-2);
    } else {
      window.history.back();
    }
    return;
  }
  if (capturePushed) {
    armSuppression();
    window.history.back();
  }
}

/**
 * Pushes a history entry for a modal sheet (Settings or Read-all).
 * System Back then closes the sheet via `onBack` without leaving the screen.
 */
export function pushSheetEntry(onBack: () => void): void {
  if (typeof window === 'undefined' || !window.history || sheetBackHandler !== null) return;
  window.history.pushState({ screen: 'sheet' }, '', window.location.href);
  sheetBackHandler = onBack;
}

/**
 * Pops the sheet history entry after the sheet closes by an on-screen action.
 * No-op if system Back already closed it.
 */
export function leaveSheetEntry(): void {
  if (typeof window === 'undefined' || !window.history || sheetBackHandler === null) return;
  sheetBackHandler = null;
  if (typeof document !== 'undefined' && (document.visibilityState === 'hidden' || document.hidden)) {
    if (window.history.state?.screen === 'sheet') {
      window.history.replaceState(null, '', window.location.href);
    }
    return;
  }
  armSuppression();
  window.history.back();
}

/**
 * Reset module-internal state (useful for tests).
 */
export function _resetNavigationState(): void {
  explorePushed = false;
  savedPushed = false;
  revisePushed = false;
  correctPushed = false;
  capturePushed = false;
  cameraBackHandler = null;
  sheetBackHandler = null;
  clearSuppression();
}

export function createBrowserNavigation(): NavigationDriver {
  return {
    pushExploreEntry,
    leaveExploreEntry,
    onBack,
    pushSavedEntry,
    leaveSavedEntry,
    onSavedBack,
    pushReviseEntry,
    leaveReviseEntry,
    onReviseBack,
    pushCorrectEntry,
    leaveCorrectEntry,
    leaveCorrectAndExploreEntries,
    onCorrectBack,
    replaceSavedEntry,
    pushCaptureEntry,
    leaveCaptureEntry,
    onCaptureBack,
    replaceSavedEntryWithExplore,
    leaveBuildEntry,
    leaveExploreAndBuildEntries,
    leaveTeachAndExploreEntries,
  };
}
