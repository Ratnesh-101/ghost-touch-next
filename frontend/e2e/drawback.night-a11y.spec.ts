import { test, expect, type Page } from '@playwright/test';
import { installPhoneSpies } from './support/phoneSpies';
import { openSampleFromStart } from './support/hostProbe';

/** NIGHT-bughunt: Draw It Back for a screen-reader user (focus, hidden corner list, canvas name). */

async function startDrawBackByAsk(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await page.locator('#gt-ask-input').fill('draw it back');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
}

test('draw mode hides the corner list, focuses Done, and returns focus to the canvas', async ({ page }) => {
  await installPhoneSpies(page);
  await page.goto('/');
  await openSampleFromStart(page, /triangle/i);
  const tree = page.getByTestId('explore-a11y-tree');
  await expect(tree.locator('button').first()).toBeAttached();

  await startDrawBackByAsk(page);
  await expect(tree).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeFocused();
  // Only Done and Cancel are reachable in the footer: the normal row is hidden.
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toHaveCount(0);

  const canvas = page.locator('canvas.gt-explore__canvas');
  const box = (await canvas.boundingBox())!;
  const pts = [[0.25, 0.25], [0.7, 0.85], [0.25, 0.85], [0.25, 0.25]].map(([x, y]) => [box.x + box.width * x!, box.y + box.height * y!]);
  await page.mouse.move(pts[0]![0]!, pts[0]![1]!);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) await page.mouse.move(x!, y!, { steps: 10 });
  await page.mouse.up();

  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Hear again' })).toBeFocused();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(canvas).toBeFocused();
  await expect(tree.locator('button').first()).toBeAttached();
});
