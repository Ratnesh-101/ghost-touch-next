import { test, expect, type Locator, type Page } from '@playwright/test';
import { installPhoneSpies } from './support/phoneSpies';
import { openSampleFromStart } from './support/hostProbe';

/**
 * Draw It Back must not resize or move the diagram canvas (Requirement 25).
 * The footer keeps its height in draw mode: the normal row is hidden in place and
 * Done and Cancel sit in an overlay over the same footer area.
 */

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const VIEWPORTS = [
  { width: 412, height: 915 },
  { width: 360, height: 640 },
] as const;

async function readBox(canvas: Locator): Promise<Box> {
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas has no bounding box');
  return box;
}

function expectSameBox(actual: Box, expected: Box): void {
  expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(0.5);
}

async function startDrawBackByAsk(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  const input = page.locator('#gt-ask-input');
  await expect(input).toBeVisible();
  await input.fill('draw it back');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('form.gt-explore__ask-form')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
}

for (const viewport of VIEWPORTS) {
  test.describe(`Draw It Back canvas stability at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('canvas box is identical while drawing and after Done', async ({ page }) => {
      await installPhoneSpies(page);
      await page.goto('/');
      await openSampleFromStart(page, /triangle/i);

      const canvas = page.locator('canvas.gt-explore__canvas');
      const before = await readBox(canvas);

      await startDrawBackByAsk(page);
      expectSameBox(await readBox(canvas), before);

      // Draw one stroke across the canvas so Done grades real ink and leaves draw mode.
      const x = before.x + before.width * 0.3;
      const y = before.y + before.height * 0.3;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + before.width * 0.4, y + before.height * 0.4, { steps: 8 });
      await page.mouse.up();
      expectSameBox(await readBox(canvas), before);

      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
      expectSameBox(await readBox(canvas), before);
    });
  });
}
