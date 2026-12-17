import { test, expect, type Page } from '@playwright/test';
import { installPhoneSpies } from './support/phoneSpies';

/**
 * End-to-end tests for Explore footer layout & canvas stability:
 * - Action buttons (including Back without flex-basis: 100%) are >= 48x48 CSS px,
 *   stay inside the viewport with zero horizontal overflow, and Back shares a row.
 * - Canvas box (x, y, width, height) stays unchanged when opening/closing Ask.
 * - Large print (`html.gt-large-print`) keeps Back inline and all buttons within viewport.
 */

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function openSample(page: Page, sample: RegExp): Promise<void> {
  await installPhoneSpies(page);
  await page.addInitScript(() => {
    window.localStorage.setItem('gt_teacher_enabled', 'true');
  });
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

async function assertFooterButtonsFit(page: Page, vp: { width: number; height: number }): Promise<void> {
  const actions = page.locator('.gt-explore__actions > button:visible');
  const count = await actions.count();
  expect(count).toBeGreaterThanOrEqual(6);

  for (let i = 0; i < count; i += 1) {
    const b = (await actions.nth(i).boundingBox())!;
    expect(b.width, `button ${i} width >= 48`).toBeGreaterThanOrEqual(47.5);
    expect(b.height, `button ${i} height >= 48`).toBeGreaterThanOrEqual(47.5);
    expect(b.x, `button ${i} left >= 0`).toBeGreaterThanOrEqual(-0.5);
    expect(b.y, `button ${i} top >= 0`).toBeGreaterThanOrEqual(-0.5);
    expect(b.x + b.width, `button ${i} right <= ${vp.width}`).toBeLessThanOrEqual(vp.width + 0.5);
    expect(b.y + b.height, `button ${i} bottom <= ${vp.height}`).toBeLessThanOrEqual(vp.height + 0.5);
  }

  const backBox = (await page.locator('.gt-explore__actions .gt-explore__back').boundingBox())!;
  expect(backBox.width, 'Back button should not span full row').toBeLessThan(vp.width * 0.6);

  const noScroll = await page.evaluate(() => {
    const el = document.scrollingElement ?? document.documentElement;
    return el.scrollWidth <= el.clientWidth + 1 && window.scrollX === 0;
  });
  expect(noScroll).toBe(true);
}

test.describe('Explore footer layout and canvas stability', () => {
  test('portrait footer buttons fit >= 48x48, Back shares row, and canvas stays stable across Ask toggle', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openSample(page, /Sample: bar chart/i);

    const vp = page.viewportSize()!;
    await assertFooterButtonsFit(page, vp);

    const canvas = page.locator('canvas.gt-explore__canvas');
    const beforeCanvas = (await canvas.boundingBox())!;
    expect(beforeCanvas.height).toBeGreaterThanOrEqual(vp.height * 0.4 - 0.5);

    await page.locator('.gt-explore__ask').tap();
    await expect(page.locator('.gt-explore__ask-form')).toBeVisible();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after opening Ask form');

    await page.locator('.gt-explore__ask-close').tap();
    await expect(page.locator('.gt-explore__ask-form')).toBeHidden();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'after closing Ask form');
  });

  test('large print keeps Back inline, buttons inside viewport, and canvas stable', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openSample(page, /Sample: bar chart/i);

    await page.evaluate(() => {
      document.documentElement.classList.add('gt-large-print');
    });
    await page.waitForTimeout(150);

    const vp = page.viewportSize()!;
    await assertFooterButtonsFit(page, vp);

    const canvas = page.locator('canvas.gt-explore__canvas');
    const beforeCanvas = (await canvas.boundingBox())!;

    await page.locator('.gt-explore__ask').tap();
    await expect(page.locator('.gt-explore__ask-form')).toBeVisible();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'large print Ask open');

    await page.locator('.gt-explore__ask-close').tap();
    await expect(page.locator('.gt-explore__ask-form')).toBeHidden();
    await page.waitForTimeout(150);
    sameBox(beforeCanvas, (await canvas.boundingBox())!, 'large print Ask close');
  });
});
