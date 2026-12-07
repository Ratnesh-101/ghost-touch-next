import { test, expect, type Page } from '@playwright/test';
import { installPhoneSpies } from './support/phoneSpies';
import { openSampleFromStart } from './support/hostProbe';

/**
 * NIGHT3: Draw It Back draws incrementally. A move strokes only the newest stroke (before: every
 * stroke), the canvas keeps its size, and the ink looks the same as a full redraw (forced by a resize).
 */

async function startDrawBackByAsk(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await page.locator('#gt-ask-input').fill('draw it back');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
}

async function canvasPixels(page: Page): Promise<{ w: number; h: number; sum: number; hash: string }> {
  return page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('canvas.gt-explore__canvas')!;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let h1 = 2166136261;
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
      h1 = Math.imul(h1 ^ d[i]!, 16777619);
      sum += d[i]!;
    }
    return { w: c.width, h: c.height, sum, hash: (h1 >>> 0).toString(16) };
  });
}

const frame = (page: Page) =>
  page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

test('draw mode: one stroke() per move, same canvas size, same pixels as a full redraw', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __strokes: number };
    w.__strokes = 0;
    const orig = CanvasRenderingContext2D.prototype.stroke;
    CanvasRenderingContext2D.prototype.stroke = function stroke(this: CanvasRenderingContext2D, ...a: []) {
      w.__strokes += 1;
      return orig.apply(this, a);
    } as typeof orig;
  });
  await installPhoneSpies(page);
  await page.goto('/');
  await openSampleFromStart(page, /triangle/i);
  const canvas = page.locator('canvas.gt-explore__canvas');
  const attrs = () => canvas.evaluate((c) => [c.getAttribute('width'), c.getAttribute('height'), c.getAttribute('style')]);
  const before = await attrs();

  await startDrawBackByAsk(page);
  const box = (await canvas.boundingBox())!;
  const at = (x: number, y: number): [number, number] => [box.x + box.width * x, box.y + box.height * y];

  for (let k = 0; k < 6; k++) {
    const y = 0.2 + k * 0.1;
    await page.mouse.move(...at(0.2, y));
    await page.mouse.down();
    await page.mouse.move(...at(0.5, y + 0.05), { steps: 8 });
    await page.mouse.move(...at(0.8, y), { steps: 8 });
    await page.mouse.up();
  }

  // A seventh stroke: count stroke() calls for single moves in the middle of it.
  await page.mouse.move(...at(0.2, 0.85));
  await page.mouse.down();
  await page.mouse.move(...at(0.3, 0.85), { steps: 3 });
  await frame(page);
  const counts: number[] = [];
  for (const x of [0.4, 0.5, 0.6]) {
    await page.evaluate(() => ((window as unknown as { __strokes: number }).__strokes = 0));
    await page.mouse.move(...at(x, 0.8));
    await frame(page);
    counts.push(await page.evaluate(() => (window as unknown as { __strokes: number }).__strokes));
  }
  await page.mouse.up();
  expect(counts).toEqual([1, 1, 1]);
  expect(await attrs()).toEqual(before);

  await frame(page);
  const incremental = await canvasPixels(page);
  expect(incremental.sum).toBeGreaterThan(0);

  // Force a full redraw: resize away and back (the only full redraws in draw mode are resize and clear).
  const vp = page.viewportSize()!;
  await page.setViewportSize({ width: vp.width - 40, height: vp.height });
  await frame(page);
  await page.waitForTimeout(200);
  // The resize really re-laid the canvas out (so the next frame is a full redraw).
  expect((await canvasPixels(page)).w).not.toBe(incremental.w);
  await page.setViewportSize(vp);
  await frame(page);
  await page.waitForTimeout(200);
  await frame(page);
  const full = await canvasPixels(page);
  expect(await attrs()).toEqual(before);
  expect(full).toEqual(incremental);

  // Grading still works on the incrementally drawn ink.
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
  expect(await attrs()).toEqual(before);
});
