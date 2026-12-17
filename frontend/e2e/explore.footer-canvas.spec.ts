import { test, expect, type Page } from '@playwright/test';
import { installPhoneSpies } from './support/phoneSpies';

/**
 * Regression spec for Explore footer/canvas layout at 360x640 on the bar chart sample:
 * - Canvas stays >= 255 px tall.
 * - Every visible footer button is >= 48x48 CSS px and inside the viewport.
 * - Back button sits alone on the last footer row (no other button shares its y).
 * - Read table button is visible in the description card, >= 48x48, and inside the viewport.
 */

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

test.describe('Explore footer and canvas regression at 360x640', () => {
  test('bar chart keeps canvas >= 255px, Back alone on last footer row, and Read table >= 48x48', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openSample(page, /Sample: bar chart/i);

    const vp = page.viewportSize()!;
    const canvasBox = (await page.locator('canvas.gt-explore__canvas').boundingBox())!;
    expect(canvasBox.height).toBeGreaterThanOrEqual(255);

    const footerButtons = page.locator('.gt-explore__actions > button:visible');
    const count = await footerButtons.count();
    expect(count).toBeGreaterThanOrEqual(1);

    const boxes: Array<{ y: number; height: number; isBack: boolean }> = [];
    for (let i = 0; i < count; i += 1) {
      const btn = footerButtons.nth(i);
      const b = (await btn.boundingBox())!;
      expect(b.width, `footer button ${i} width >= 48`).toBeGreaterThanOrEqual(47.5);
      expect(b.height, `footer button ${i} height >= 48`).toBeGreaterThanOrEqual(47.5);
      expect(b.x, `footer button ${i} left >= 0`).toBeGreaterThanOrEqual(-0.5);
      expect(b.y, `footer button ${i} top >= 0`).toBeGreaterThanOrEqual(-0.5);
      expect(b.x + b.width, `footer button ${i} right <= ${vp.width}`).toBeLessThanOrEqual(vp.width + 0.5);
      expect(b.y + b.height, `footer button ${i} bottom <= ${vp.height}`).toBeLessThanOrEqual(vp.height + 0.5);
      const isBack = await btn.evaluate((el) => el.classList.contains('gt-explore__back'));
      boxes.push({ y: b.y, height: b.height, isBack });
    }

    const backBtn = page.locator('.gt-explore__actions .gt-explore__back');
    await expect(backBtn).toBeVisible();
    const backBox = (await backBtn.boundingBox())!;
    const maxY = Math.max(...boxes.map((b) => b.y));
    expect(Math.abs(backBox.y - maxY)).toBeLessThanOrEqual(1);
    const sameRowButtons = boxes.filter(
      (b) => !b.isBack && Math.abs(b.y - backBox.y) < backBox.height * 0.5,
    );
    expect(sameRowButtons).toEqual([]);

    const readTableBtn = page.getByTestId('explore-read-table');
    await expect(readTableBtn).toBeVisible();
    const rtBox = (await readTableBtn.boundingBox())!;
    expect(rtBox.width).toBeGreaterThanOrEqual(47.5);
    expect(rtBox.height).toBeGreaterThanOrEqual(47.5);
    expect(rtBox.x).toBeGreaterThanOrEqual(-0.5);
    expect(rtBox.y).toBeGreaterThanOrEqual(-0.5);
    expect(rtBox.x + rtBox.width).toBeLessThanOrEqual(vp.width + 0.5);
    expect(rtBox.y + rtBox.height).toBeLessThanOrEqual(vp.height + 0.5);
  });
});
