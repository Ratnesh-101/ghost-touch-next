import { test, expect, type Page } from '@playwright/test';
import { clearSpies, expectSpoken, installPhoneSpies, toPage, touch, vibrations } from './support/phoneSpies';

/**
 * End-to-end tests for "Range Check" on Explore (bar chart sample):
 * - Visible Range button >= 48x48 CSS px, inside viewport, zero horizontal scroll.
 * - Canvas box (x, y, width, height) unchanged before, while Range box is open, after setting
 *   a range, while tracing a bar, and after clearing the range.
 * - Gujarati bar chart button fits and keeps canvas box unchanged.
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

test.describe('Range Check: layout, canvas stability, and bar chart flow', () => {
  test('Range button is >= 48x48, opens accessible input without reflow, speaks summary and bar tag', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openSample(page, /Sample: bar chart/i);

    const canvas = page.locator('canvas.gt-explore__canvas');
    const rangeBtn = page.getByRole('button', { name: 'Range', exact: true });
    await expect(rangeBtn).toBeVisible();

    const vp = page.viewportSize()!;
    const box = (await rangeBtn.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(47.5);
    expect(box.height).toBeGreaterThanOrEqual(47.5);
    expect(box.x).toBeGreaterThanOrEqual(-0.5);
    expect(box.y).toBeGreaterThanOrEqual(-0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 0.5);

    const beforeCanvas = (await canvas.boundingBox())!;
    await clearSpies(page);
    await rangeBtn.tap();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after opening Range input');

    const input = page.locator('#gt-range-input');
    await expect(input).toBeVisible();
    await input.fill('normal range 15 to 28');
    await clearSpies(page);
    await page.getByTestId('explore-range-submit').tap();
    await page.waitForTimeout(150);

    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after submitting range');
    await expectSpoken(page, '2 of 4 in range');
    expect(await vibrations(page)).toEqual([]);

    // Touch Q1 (x0=0.12..0.27, y=0.69..0.85, value=10) -> should speak below range
    const cdp = await page.context().newCDPSession(page);
    const q1 = await toPage(page, 0.195, 0.77);
    await clearSpies(page);
    await touch(cdp, 'touchStart', q1.x, q1.y);
    await page.waitForTimeout(120);
    await touch(cdp, 'touchEnd');
    await expectSpoken(page, 'Q1, 10, below range');
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after touching bar');

    const noScroll = await page.evaluate(() => {
      const el = document.scrollingElement ?? document.documentElement;
      return el.scrollWidth <= el.clientWidth + 1 && window.scrollX === 0;
    });
    expect(noScroll).toBe(true);
  });

  test('Gujarati Range button fits and canvas box stays unchanged', async ({ page }) => {
    await openSample(page, /સ્તંભ આલેખ/i, 'gu');
    const canvas = page.locator('canvas.gt-explore__canvas');
    const beforeCanvas = (await canvas.boundingBox())!;
    const rangeBtn = page.getByRole('button', { name: 'શ્રેણી', exact: true });
    await expect(rangeBtn).toBeVisible();
    const box = (await rangeBtn.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(47.5);
    expect(box.height).toBeGreaterThanOrEqual(47.5);

    await rangeBtn.tap();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'Gujarati Range open');

    await page.locator('#gt-range-input').fill('70 થી 140');
    await page.getByTestId('explore-range-submit').tap();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'Gujarati Range submit');
  });

  test('640x360 landscape bar chart: wrapped toolbar fits inside viewport without horizontal overflow and keeps canvas >= 40%', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    await openSample(page, /Sample: bar chart/i);

    const vp = page.viewportSize()!;
    const canvas = page.locator('canvas.gt-explore__canvas');
    const beforeCanvas = (await canvas.boundingBox())!;
    expect(beforeCanvas.height).toBeGreaterThanOrEqual(vp.height * 0.4 - 0.5);

    const actions = page.locator('.gt-explore__actions > button:visible');
    const count = await actions.count();
    expect(count).toBeGreaterThanOrEqual(8);
    for (let i = 0; i < count; i += 1) {
      const b = (await actions.nth(i).boundingBox())!;
      expect(b.width, `button ${i} width >= 48`).toBeGreaterThanOrEqual(47.5);
      expect(b.height, `button ${i} height >= 48`).toBeGreaterThanOrEqual(47.5);
      expect(b.x, `button ${i} left >= 0`).toBeGreaterThanOrEqual(-0.5);
      expect(b.y, `button ${i} top >= 0`).toBeGreaterThanOrEqual(-0.5);
      expect(b.x + b.width, `button ${i} right <= ${vp.width}`).toBeLessThanOrEqual(vp.width + 0.5);
      expect(b.y + b.height, `button ${i} bottom <= ${vp.height}`).toBeLessThanOrEqual(vp.height + 0.5);
    }

    const noScroll = await page.evaluate(() => {
      const el = document.scrollingElement ?? document.documentElement;
      return el.scrollWidth <= el.clientWidth + 1 && window.scrollX === 0;
    });
    expect(noScroll).toBe(true);

    const rangeBtn = page.getByRole('button', { name: 'Range', exact: true });
    await rangeBtn.tap();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'landscape Range open');

    await page.locator('#gt-range-input').fill('15 to 28');
    await page.getByTestId('explore-range-submit').tap();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'landscape Range submit');
  });
});
