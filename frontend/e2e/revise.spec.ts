import { test, expect, type Locator, type Page } from '@playwright/test';
import { installPhoneSpies } from './support/phoneSpies';

/**
 * Revise from memory, end to end on the real build (Chromium with phone emulation).
 *
 * Covers both MEMORY choice questions (locked silent canvas, >= 48px choice buttons inside the
 * overlay in diagram order, canvas unlocks on feedback) and TOUCH questions (when choices cannot
 * be offered), verifying the canvas box is identical across every state (memory question, touch
 * question, feedback, done, nothing due).
 */

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const TITLE = 'Tue is the tallest bar';

const SAVED_ENTRY = {
  id: 'e2e-revise-bars',
  createdAt: 1_000,
  title: TITLE,
  thumbnailDataUrl: '',
  pinned: false,
  scene: {
    kind: 'bar_chart',
    title: TITLE,
    // The scene guard rejects a saved scene without these arrays, so they must be present.
    points: [],
    segments: [],
    polylines: [],
    bars: [
      { id: 'b1', label: 'Mon', value: 3, x0: 0.1, x1: 0.3, y_top: 0.7, y_base: 0.9 },
      { id: 'b2', label: 'Tue', value: 7, x0: 0.4, x1: 0.6, y_top: 0.1, y_base: 0.9 },
      { id: 'b3', label: 'Wed', value: 5, x0: 0.7, x1: 0.9, y_top: 0.3, y_base: 0.9 },
    ],
  },
};

/** Bar chart with an unlabelled bar so tallestBar stays a touch question. */
const TOUCH_ENTRY = {
  id: 'e2e-revise-touch-bars',
  createdAt: 2_000,
  title: 'Unlabelled bar is tallest',
  thumbnailDataUrl: '',
  pinned: false,
  scene: {
    kind: 'bar_chart',
    title: 'Unlabelled bar is tallest',
    points: [],
    segments: [],
    polylines: [],
    bars: [
      { id: 'b1', label: 'Mon', value: 3, x0: 0.1, x1: 0.3, y_top: 0.7, y_base: 0.9 },
      { id: 'b2', label: '', value: 7, x0: 0.4, x1: 0.6, y_top: 0.1, y_base: 0.9 },
      { id: 'b3', label: 'Wed', value: 5, x0: 0.7, x1: 0.9, y_top: 0.3, y_base: 0.9 },
    ],
  },
};

const REVISE_KEY = 'gt_revise_state';

async function readBox(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('canvas has no bounding box');
  return box;
}

function expectSameBox(actual: Box, expected: Box): void {
  expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(0.5);
}

/** Write one saved diagram straight into the app's IndexedDB store (same DB, version and store). */
async function seedSavedDiagram(page: Page, entry = SAVED_ENTRY): Promise<void> {
  await page.evaluate(async (item) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('ghost-touch', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('saved-diagrams')) {
          req.result.createObjectStore('saved-diagrams', { keyPath: 'id' });
        }
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('saved-diagrams', 'readwrite');
        tx.objectStore('saved-diagrams').put(item);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, entry);
}

async function openReviseFromStart(page: Page): Promise<void> {
  await page.locator('.gt-start-surface').click();
  await page.getByRole('button', { name: 'Saved diagrams' }).click();
  await expect(page.locator('.gt-saved')).toBeVisible();
  // The Saved list announces its titles by design. Wait until that announcement has been spoken,
  // then clear the log, so the checks below see only quiz speech.
  await expect.poll(async () => (await spokenTexts(page)).some((s) => s.includes('Saved diagrams'))).toBe(true);
  await page.evaluate(() => {
    const pt = (window as unknown as { __pt?: { utterances: unknown[] } }).__pt;
    if (pt) pt.utterances.length = 0;
  });
  await page.getByRole('button', { name: 'Revise', exact: true }).click();
  await expect(page.getByTestId('revise-root')).toBeVisible();
}

async function spokenTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const pt = (window as unknown as { __pt?: { utterances: Array<{ text: string }> } }).__pt;
    return pt ? pt.utterances.map((u) => u.text) : [];
  });
}

test.describe('Revise from memory', () => {
  test('canvas box is identical in memory-choice question, feedback, done and nothing-due; canvas is locked until answered', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await installPhoneSpies(page);
    await page.goto('/');
    await seedSavedDiagram(page);
    await openReviseFromStart(page);

    const root = page.getByTestId('revise-root');
    const canvas = page.getByTestId('revise-canvas');
    await expect(root).toHaveAttribute('data-phase', 'question');
    await expect(root).toHaveAttribute('data-mode', 'choice');
    const before = await readBox(canvas);

    // Choices live inside the overlay in diagram order and meet >= 48px touch target size.
    const overlay = page.getByTestId('revise-overlay');
    await expect(overlay).toBeVisible();
    const choiceBtns = overlay.locator('[data-testid^="revise-choice-"]');
    await expect(choiceBtns).toHaveCount(3);
    expect(await choiceBtns.allInnerTexts()).toEqual(['Mon', 'Tue', 'Wed']);
    for (let i = 0; i < 3; i++) {
      const btnBox = await readBox(choiceBtns.nth(i));
      expect(btnBox.width).toBeGreaterThanOrEqual(48);
      expect(btnBox.height).toBeGreaterThanOrEqual(48);
    }

    // No label, value or scene title is spoken while the answer is hidden.
    for (const text of await spokenTexts(page)) {
      expect(text).not.toContain(TITLE);
      expect(text).not.toMatch(/\bMon\b|\bTue\b|\bWed\b/);
    }

    // Canvas is locked: pressing on the canvas area produces no speech or submission.
    const countBeforeTouch = (await spokenTexts(page)).length;
    // A corner of the diagram area: the choice buttons cover its middle.
    await page.mouse.move(before.x + 4, before.y + 4);
    await page.mouse.down();
    await page.mouse.up();
    await expect(root).toHaveAttribute('data-phase', 'question');
    expect((await spokenTexts(page)).length).toBe(countBeforeTouch);
    expectSameBox(await readBox(canvas), before);

    // Choose the right answer ("Tue"): feedback unlocks the canvas, box unchanged.
    await page.getByTestId('revise-choice-b2').click();
    await expect(root).toHaveAttribute('data-phase', 'feedback');
    await expect(page.getByText(/Right!/)).toBeVisible();
    await expect(overlay).toBeHidden();
    expectSameBox(await readBox(canvas), before);

    await page.getByTestId('revise-next').click();
    await expect(root).toHaveAttribute('data-phase', 'done');
    await expect(page.getByRole('button', { name: 'Practise anyway', exact: true })).toBeVisible();
    expectSameBox(await readBox(canvas), before);

    // Practise anyway starts a question again on the same canvas box.
    await page.getByRole('button', { name: 'Practise anyway', exact: true }).click();
    await expect(root).toHaveAttribute('data-phase', 'question');
    expectSameBox(await readBox(canvas), before);

    // Back to the list, then nothing is due: the same canvas box again.
    await page.getByTestId('revise-stop').click();
    await expect(page.locator('.gt-saved')).toBeVisible();

    await page.evaluate(
      ([k, dueAt]) => {
        localStorage.setItem(
          k,
          JSON.stringify({
            version: 1,
            boxes: { 'e2e-revise-bars': { box: 2, dueAt, lastReviewedAt: Date.now() } },
          }),
        );
      },
      [REVISE_KEY, Date.now() + 30 * 86_400_000],
    );
    await page.getByRole('button', { name: 'Revise', exact: true }).click();
    await expect(root).toHaveAttribute('data-phase', 'nothing-due');
    expectSameBox(await readBox(canvas), before);

    expect(pageErrors).toEqual([]);
  });

  test('canvas box is identical across touch-question, feedback and done when choices are not possible', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await installPhoneSpies(page);
    await page.goto('/');
    await seedSavedDiagram(page, TOUCH_ENTRY);
    await openReviseFromStart(page);

    const root = page.getByTestId('revise-root');
    const canvas = page.getByTestId('revise-canvas');
    await expect(root).toHaveAttribute('data-phase', 'question');
    await expect(root).toHaveAttribute('data-mode', 'touch');
    const before = await readBox(canvas);

    // Nothing has been felt yet: "This is my answer" must not mark the answer wrong.
    await page.getByTestId('revise-submit').click();
    await expect(root).toHaveAttribute('data-phase', 'question');
    await expect(page.getByText('Nothing was felt yet')).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), REVISE_KEY)).toBeNull();
    expectSameBox(await readBox(canvas), before);

    // Feeling the tallest bar does not submit by itself.
    await page.mouse.move(before.x + before.width * 0.5, before.y + before.height * 0.5);
    await page.mouse.down();
    await page.mouse.up();
    await expect(root).toHaveAttribute('data-phase', 'question');
    expectSameBox(await readBox(canvas), before);

    // Submit the felt answer: right, then Next.
    await page.getByTestId('revise-submit').click();
    await expect(root).toHaveAttribute('data-phase', 'feedback');
    await expect(page.getByText(/Right!/)).toBeVisible();
    expectSameBox(await readBox(canvas), before);

    await page.getByTestId('revise-next').click();
    await expect(root).toHaveAttribute('data-phase', 'done');
    expectSameBox(await readBox(canvas), before);
    expect(pageErrors).toEqual([]);
  });

  test('Back from the quiz returns to the saved list', async ({ page }) => {
    await installPhoneSpies(page);
    await page.goto('/');
    await seedSavedDiagram(page);
    await openReviseFromStart(page);

    await page.getByTestId('revise-back').click();
    await expect(page.locator('.gt-saved')).toBeVisible();
  });
});
