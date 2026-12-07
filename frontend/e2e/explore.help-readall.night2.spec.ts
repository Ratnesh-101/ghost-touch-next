import { test, expect, type Page } from '@playwright/test';

/**
 * NIGHT2-help: after Help, the status card stays the same size (so the canvas does not move),
 * scrolls to the rest of Help, and offers Read all. Covers the geometry, graph and bar samples.
 */
async function open(page: Page, name: RegExp): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Ghost Touch.*begin/i }).click();
  await page.getByRole('button', { name }).click();
  await expect(page.locator('canvas.gt-explore__canvas')).toBeVisible();
  await page.waitForTimeout(400);
}

const SAMPLES = [
  ['triangle', /triangle/i, null],
  ['sine', /sine/i, /draw it back/],
  ['bar chart', /bar chart/i, /which bar is biggest/],
] as const;

for (const [label, button, extra] of SAMPLES) {
  for (const vp of [{ width: 320, height: 640 }, { width: 384, height: 832 }]) {
    test(`Help on ${label} at ${vp.width}x${vp.height}: fixed card and canvas, scrollable, Read all`, async ({ page }) => {
      await page.setViewportSize(vp);
      await open(page, button);
      const canvas = page.locator('canvas.gt-explore__canvas');
      const card = page.locator('.gt-explore__status-card');
      const canvasBefore = await canvas.boundingBox();
      const cardBefore = await card.boundingBox();

      await page.getByRole('button', { name: 'Help', exact: true }).click();
      await expect(card).toHaveClass(/gt-explore__status-card--help/);
      const status = page.locator('.gt-explore__status');
      if (extra) expect(await status.innerText()).toMatch(extra);

      const readAll = page.getByRole('button', { name: 'Read all' });
      await expect(readAll).toBeVisible();
      const box = await readAll.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(48);
      expect(box!.height).toBeGreaterThanOrEqual(48);

      // Help text is not clamped: the fixed-height card scrolls to the rest (help-fixes test b).
      const overflowY = await card.evaluate((el) => getComputedStyle(el).overflowY);
      expect(['auto', 'scroll']).toContain(overflowY);
      expect(await canvas.boundingBox()).toEqual(canvasBefore);
      expect(await card.boundingBox()).toEqual(cardBefore);

      await readAll.click();
      await expect(page.getByText(/Drag one finger to feel the diagram/).last()).toBeVisible();
    });
  }
}
