import { test, expect, type Page } from '@playwright/test';

/**
 * Sound Sketch ("Hear the shape") layout (Requirement 25): the new footer button is at least
 * 48 x 48 CSS px and inside the viewport, the page never scrolls sideways, and the canvas box does
 * not move or change size while the overview plays (about 4 s) or after it. Checked on both Galaxy
 * projects, on the three samples, on a compact 360 x 640 phone, and in Gujarati.
 */

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function openSample(page: Page, sample: RegExp, lang?: string): Promise<void> {
  // Teacher tools on, so Correct is in the footer too (the busiest layout).
  await page.addInitScript((language) => {
    window.localStorage.setItem('gt_teacher_enabled', 'true');
    if (language) window.localStorage.setItem('gt_language', language);
  }, lang);
  await page.goto('/');
  const start = page.getByRole('button', { name: /Ghost Touch.*begin|ગોસ્ટ ટચ|શરૂ/i });
  await expect(start).toBeVisible();
  await start.click();
  const sampleBtn = page.getByRole('button', { name: sample });
  await expect(sampleBtn).toBeVisible();
  await sampleBtn.click();
  await expect(page.locator('canvas.gt-explore__canvas')).toBeVisible();
  await page.waitForTimeout(300);
}

async function assertInside(page: Page, box: Box | null, name: string): Promise<void> {
  const vp = page.viewportSize()!;
  expect(box, `${name} box`).not.toBeNull();
  const b = box!;
  expect(b.width, `${name} width`).toBeGreaterThanOrEqual(47.5);
  expect(b.height, `${name} height`).toBeGreaterThanOrEqual(47.5);
  expect(b.x).toBeGreaterThanOrEqual(-0.5);
  expect(b.y).toBeGreaterThanOrEqual(-0.5);
  expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 0.5);
  expect(b.y + b.height).toBeLessThanOrEqual(vp.height + 0.5);
}

async function assertNoSideScroll(page: Page): Promise<void> {
  const m = await page.evaluate(() => {
    const el = document.scrollingElement ?? document.documentElement;
    return { sw: el.scrollWidth, cw: el.clientWidth, sx: window.scrollX };
  });
  expect(m.sw).toBeLessThanOrEqual(m.cw + 1);
  expect(m.sx).toBe(0);
}

function same(a: Box, b: Box, when: string): void {
  for (const k of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(a[k] - b[k]), `canvas ${k} moved at ${when}`).toBeLessThanOrEqual(0.5);
  }
}

/** Tap Hear the shape and sample the canvas box through the whole overview and after it. */
async function playAndCheckCanvas(page: Page, buttonName: string): Promise<void> {
  const canvas = page.locator('canvas.gt-explore__canvas');
  const sketch = page.getByRole('button', { name: buttonName, exact: true });
  await expect(sketch).toBeVisible();
  await assertInside(page, await sketch.boundingBox(), buttonName);

  const before = (await canvas.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(before.height).toBeGreaterThanOrEqual(vp.height * 0.4 - 0.5);

  await sketch.tap();
  for (let t = 0; t <= 5000; t += 500) {
    await page.waitForTimeout(500);
    same(before, (await canvas.boundingBox())!, `${t + 500} ms`);
  }
  // The count is spoken and shown in the fixed-height status area; the canvas stays put.
  same(before, (await canvas.boundingBox())!, 'after the count');
  await assertInside(page, await sketch.boundingBox(), `${buttonName} after`);
  await assertNoSideScroll(page);
}

test.describe('Sound Sketch: canvas stays still, button fits', () => {
  for (const [label, re] of [
    ['triangle', /Sample: triangle/i],
    ['sine graph', /Sample: sine graph/i],
    ['bar chart', /Sample: bar chart/i],
  ] as const) {
    test(`${label}: play the overview, canvas box unchanged, controls inside the viewport`, async ({ page }) => {
      await openSample(page, re);
      await assertNoSideScroll(page);
      for (const name of ['Back', 'Where am I', 'Ask', 'Help', 'Correct']) {
        await assertInside(page, await page.getByRole('button', { name, exact: true }).boundingBox(), name);
      }
      await playAndCheckCanvas(page, 'Hear the shape');
    });
  }

  test('pressing again stops it without moving the canvas', async ({ page }) => {
    await openSample(page, /Sample: triangle/i);
    const canvas = page.locator('canvas.gt-explore__canvas');
    const sketch = page.getByRole('button', { name: 'Hear the shape', exact: true });
    const before = (await canvas.boundingBox())!;
    await sketch.tap();
    await page.waitForTimeout(800);
    await sketch.tap();
    await page.waitForTimeout(300);
    same(before, (await canvas.boundingBox())!, 'after stop');
    await expect(page.locator('.gt-explore__status')).toContainText('Stopped hearing the shape.');
  });

  test('360 x 640 compact phone: button fits and canvas stays at least 40% and still', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openSample(page, /Sample: triangle/i);
    for (const name of ['Back', 'Where am I', 'Ask', 'Help', 'Correct']) {
      await assertInside(page, await page.getByRole('button', { name, exact: true }).boundingBox(), name);
    }
    await playAndCheckCanvas(page, 'Hear the shape');
  });

  test('Gujarati: translated button fits and the canvas stays still', async ({ page }) => {
    await openSample(page, /ત્રિકોણ/i, 'gu');
    await playAndCheckCanvas(page, 'આકાર સાંભળો');
  });
});
