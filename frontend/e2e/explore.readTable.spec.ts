import { test, expect, type Page } from '@playwright/test';
import { clearSpies, expectSpoken, installPhoneSpies, vibrations } from './support/phoneSpies';

/**
 * End-to-end tests for "Read table" on Explore (bar chart and sine graph samples):
 * - Visible Read table button >= 48x48 CSS px, inside viewport, zero horizontal scroll.
 * - Canvas box (x, y, width, height) unchanged before and after tapping Read table.
 * - Bar chart speaks all bar values left-to-right and total; sine graph speaks landmarks left-to-right.
 * - Gujarati Read table button fits and keeps canvas box unchanged.
 */

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function openSample(page: Page, sample: RegExp, lang?: string): Promise<void> {
  await installPhoneSpies(page);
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

function sameBox(a: Box, b: Box, label: string): void {
  for (const k of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(a[k] - b[k]), `canvas ${k} changed at ${label}`).toBeLessThanOrEqual(0.5);
  }
}

test.describe('Read table: layout, canvas stability, and offline speech', () => {
  test('bar chart: Read table button is >= 48x48, keeps canvas still, and speaks all bars in order', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openSample(page, /Sample: bar chart/i);

    const canvas = page.locator('canvas.gt-explore__canvas');
    const btn = page.getByRole('button', { name: 'Read table', exact: true });
    await expect(btn).toBeVisible();

    const vp = page.viewportSize()!;
    const box = (await btn.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(47.5);
    expect(box.height).toBeGreaterThanOrEqual(47.5);
    expect(box.x).toBeGreaterThanOrEqual(-0.5);
    expect(box.y).toBeGreaterThanOrEqual(-0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 0.5);

    const beforeCanvas = (await canvas.boundingBox())!;
    await clearSpies(page);
    await btn.tap();
    await page.waitForTimeout(150);

    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after Read table on bar chart');
    await expectSpoken(
      page,
      'Bar 1 of 4: Q1, 10. Bar 2 of 4: Q2, 25. Bar 3 of 4: Q3, 18. Bar 4 of 4: Q4, 32. Total 4 bars.',
    );
    expect(await vibrations(page)).toEqual([]);

    const noScroll = await page.evaluate(() => {
      const el = document.scrollingElement ?? document.documentElement;
      return el.scrollWidth <= el.clientWidth + 1 && window.scrollX === 0;
    });
    expect(noScroll).toBe(true);
  });

  test('sine graph: Read table button speaks landmarks left-to-right without changing canvas', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openSample(page, /Sample: sine graph/i);

    const canvas = page.locator('canvas.gt-explore__canvas');
    const btn = page.getByRole('button', { name: 'Read table', exact: true });
    await expect(btn).toBeVisible();

    const beforeCanvas = (await canvas.boundingBox())!;
    await clearSpies(page);
    await btn.tap();
    await page.waitForTimeout(150);

    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after Read table on sine graph');
    await expectSpoken(page, '1 of 5: x-axis crossing, left.');
    await expectSpoken(page, 'Total 5 landmarks.');
  });

  test('Gujarati Read table button fits and keeps canvas box unchanged', async ({ page }) => {
    await openSample(page, /સ્તંભ આલેખ/i, 'gu');
    const canvas = page.locator('canvas.gt-explore__canvas');
    const beforeCanvas = (await canvas.boundingBox())!;
    const btn = page.getByRole('button', { name: 'કોષ્ટક વાંચો', exact: true });
    await expect(btn).toBeVisible();
    const box = (await btn.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(47.5);
    expect(box.height).toBeGreaterThanOrEqual(47.5);

    await btn.tap();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after Gujarati Read table');
  });
});
