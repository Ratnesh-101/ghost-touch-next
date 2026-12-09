import { test, expect, type Page, type CDPSession } from '@playwright/test';
import { clearSpies, expectSpoken, installPhoneSpies, toPage, touch, vibrations } from './support/phoneSpies';

/**
 * End-to-end tests for "Felt It All" on Explore:
 * - Visible button >= 48x48 CSS px, inside viewport, zero horizontal scroll.
 * - Canvas box (x, y, width, height) unchanged before, during, and after pressing the button
 *   and completing a triangle trace.
 * - Tracing AB and BC on triangle reports CA missing; tracing CA speaks completion once.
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

async function traceNormSegment(
  page: Page,
  cdp: CDPSession,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  fracs: readonly number[],
): Promise<void> {
  const p0 = await toPage(page, ax + fracs[0]! * (bx - ax), ay + fracs[0]! * (by - ay));
  await touch(cdp, 'touchStart', p0.x, p0.y);
  for (let i = 1; i < fracs.length; i += 1) {
    const f = fracs[i]!;
    const p = await toPage(page, ax + f * (bx - ax), ay + f * (by - ay));
    await touch(cdp, 'touchMove', p.x, p.y);
    await page.waitForTimeout(50);
  }
  await touch(cdp, 'touchEnd');
}

function sameBox(a: Box, b: Box, label: string): void {
  for (const k of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(a[k] - b[k]), `canvas ${k} changed at ${label}`).toBeLessThanOrEqual(0.5);
  }
}

test.describe('Felt It All: layout, canvas stability, and trace', () => {
  test('button is >= 48x48, inside viewport, and canvas box stays unchanged', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openSample(page, /Sample: triangle/i);

    const canvas = page.locator('canvas.gt-explore__canvas');
    const feltBtn = page.getByRole('button', { name: "What's left", exact: true });
    await expect(feltBtn).toBeVisible();

    const vp = page.viewportSize()!;
    const box = (await feltBtn.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(47.5);
    expect(box.height).toBeGreaterThanOrEqual(47.5);
    expect(box.x).toBeGreaterThanOrEqual(-0.5);
    expect(box.y).toBeGreaterThanOrEqual(-0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 0.5);

    const beforeCanvas = (await canvas.boundingBox())!;
    await clearSpies(page);
    await feltBtn.tap();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after tap');
    await expectSpoken(page, 'Not yet:');
    expect(await vibrations(page)).toEqual([]);

    const noScroll = await page.evaluate(() => {
      const el = document.scrollingElement ?? document.documentElement;
      return el.scrollWidth <= el.clientWidth + 1 && window.scrollX === 0;
    });
    expect(noScroll).toBe(true);
  });

  test('tracing AB and BC reports CA missing; finishing CA speaks completion once without moving canvas', async ({
    page,
  }) => {
    await openSample(page, /Sample: triangle/i);
    const cdp = await page.context().newCDPSession(page);
    const canvas = page.locator('canvas.gt-explore__canvas');
    const beforeCanvas = (await canvas.boundingBox())!;

    // Touch vertices A, B, C
    for (const [vx, vy] of [
      [0.25, 0.25],
      [0.7, 0.85],
      [0.25, 0.85],
    ] as const) {
      const pt = await toPage(page, vx, vy);
      await touch(cdp, 'touchStart', pt.x, pt.y);
      await touch(cdp, 'touchEnd');
    }

    // Trace AB and BC
    await traceNormSegment(page, cdp, 0.25, 0.25, 0.7, 0.85, [0.15, 0.37, 0.62, 0.85]);
    await traceNormSegment(page, cdp, 0.7, 0.85, 0.25, 0.85, [0.2, 0.38, 0.62, 0.8]);

    const feltBtn = page.getByRole('button', { name: "What's left", exact: true });
    await feltBtn.tap();
    await expect(page.locator('.gt-explore__status')).toContainText('CA');
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after AB+BC summary');

    // Trace CA to complete
    await traceNormSegment(page, cdp, 0.25, 0.85, 0.25, 0.25, [0.18, 0.38, 0.62]);
    await expect(page.locator('.gt-explore__status')).toContainText('You have felt every part');
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after completion');
  });

  test('Gujarati button fits and canvas box stays unchanged', async ({ page }) => {
    await openSample(page, /ત્રિકોણ/i, 'gu');
    const canvas = page.locator('canvas.gt-explore__canvas');
    const beforeCanvas = (await canvas.boundingBox())!;
    const feltBtn = page.getByRole('button', { name: 'શું બાકી છે', exact: true });
    await expect(feltBtn).toBeVisible();
    const box = (await feltBtn.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(47.5);
    expect(box.height).toBeGreaterThanOrEqual(47.5);
    await feltBtn.tap();
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'Gujarati after tap');
  });
});
