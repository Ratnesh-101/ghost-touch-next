import { test, expect, type Page } from '@playwright/test';
import {
  controlProblems,
  horizontalOverflow,
  openSampleFromStart,
} from './support/hostProbe';

/**
 * End-to-end verification for Display options (High contrast & Large print) across Start, Capture,
 * and Explore screens on an emulated mobile viewport (384x832).
 * Emulated Chromium, NOT phone or TalkBack testing.
 */

type Screen = 'start' | 'capture' | 'explore';

const SCREENS: ReadonlyArray<Screen> = ['start', 'capture', 'explore'];

async function toggleSettingsSwitch(page: Page, switchName: RegExp): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Ghost Touch.*begin/i }).click();
  await page.getByRole('button', { name: /Settings:/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const sw = dialog.getByRole('switch', { name: switchName });
  await expect(sw).toBeVisible();
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: /Close settings/i }).click();
  await expect(dialog).toBeHidden();
}

async function navigateToScreen(page: Page, screen: Screen): Promise<void> {
  await page.goto('/');
  if (screen === 'start') {
    await expect(page.getByRole('button', { name: /Ghost Touch.*begin/i })).toBeVisible();
    return;
  }
  if (screen === 'capture') {
    await page.getByRole('button', { name: /Ghost Touch.*begin/i }).click();
    await expect(page.getByRole('button', { name: /Sample: triangle/i })).toBeVisible();
    return;
  }
  await openSampleFromStart(page, /Sample: triangle/i);
}

interface ContrastFailure {
  readonly element: string;
  readonly fg: string;
  readonly bg: string;
  readonly ratio: number;
}

async function contrastFailures(page: Page): Promise<ContrastFailure[]> {
  return page.evaluate(() => {
    const parseColor = (raw: string): [number, number, number, number] | null => {
      const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
      if (!m) return null;
      return [
        Number(m[1]),
        Number(m[2]),
        Number(m[3]),
        m[4] === undefined ? 1 : Number(m[4]),
      ];
    };

    const toLinear = (c: number): number => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };

    const luminance = (rgb: [number, number, number]): number =>
      0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);

    const ratioOf = (fg: [number, number, number], bg: [number, number, number]): number => {
      const l1 = luminance(fg);
      const l2 = luminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const effectiveBg = (el: Element): [number, number, number] => {
      let cur: Element | null = el;
      while (cur) {
        const bg = parseColor(getComputedStyle(cur).backgroundColor);
        if (bg && bg[3] > 0.9) {
          return [bg[0], bg[1], bg[2]];
        }
        cur = cur.parentElement;
      }
      const bodyBg = parseColor(getComputedStyle(document.body).backgroundColor);
      return bodyBg ? [bodyBg[0], bodyBg[1], bodyBg[2]] : [0, 0, 0];
    };

    const failures: Array<{ element: string; fg: string; bg: string; ratio: number }> = [];
    const targets = document.querySelectorAll('body, p, h1, h2, h3, span, button');
    for (const el of Array.from(targets)) {
      if (el.closest('[aria-hidden="true"]')) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      const hasDirectText = Array.from(el.childNodes).some(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0,
      );
      if (!hasDirectText && el.tagName !== 'BUTTON') continue;

      const fg = parseColor(style.color);
      if (!fg) continue;
      const bg = effectiveBg(el);
      const ratio = ratioOf([fg[0], fg[1], fg[2]], bg);
      if (ratio < 7.0) {
        const tag = el.tagName.toLowerCase();
        const cls = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)[0] ?? '';
        failures.push({
          element: `${tag}${cls ? `.${cls}` : ''}`,
          fg: style.color,
          bg: `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`,
          ratio: Number(ratio.toFixed(2)),
        });
      }
    }
    return failures;
  });
}

async function clippedTextControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const btn of Array.from(document.querySelectorAll('button, [role="button"]'))) {
      if (btn.closest('[aria-hidden="true"]')) continue;
      const style = getComputedStyle(btn);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = btn.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      if (btn.scrollWidth > btn.clientWidth + 2 || btn.scrollHeight > btn.clientHeight + 2) {
        const label = (btn.textContent ?? '').replace(/\s+/g, ' ').trim();
        out.push(
          `${label || btn.className}: scroll ${btn.scrollWidth}x${btn.scrollHeight} > client ${btn.clientWidth}x${btn.clientHeight}`,
        );
      }
    }
    return out;
  });
}

test.describe('Display options e2e', () => {
  test.use({ viewport: { width: 384, height: 832 } });

  test('High contrast: >= 7:1 contrast, visible diagram strokes, >= 48px targets, and 0 overflow', async ({
    page,
  }) => {
    await toggleSettingsSwitch(page, /^High contrast$/i);

    for (const screen of SCREENS) {
      await navigateToScreen(page, screen);
      await expect(page.locator('html')).toHaveClass(/gt-high-contrast/);
      await expect.poll(() => horizontalOverflow(page)).toBe(0);
      expect(await controlProblems(page), `${screen} controlProblems`).toEqual([]);
      expect(await contrastFailures(page), `${screen} contrastFailures`).toEqual([]);

      const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(bodyBg).toBe('rgb(0, 0, 0)');
    }

    // Verify bright yellow focus ring on keyboard focus in High contrast
    await navigateToScreen(page, 'capture');
    await page.keyboard.press('Tab');
    const focusOutline = await page.evaluate(() => {
      const el = document.activeElement;
      return el ? getComputedStyle(el).outlineColor : '';
    });
    expect(focusOutline).toBe('rgb(255, 255, 0)');

    // Verify Explore canvas renders clearly visible diagram strokes on pure black
    await navigateToScreen(page, 'explore');
    const hasVisibleStrokes = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas.gt-explore__canvas');
      if (!canvas) return false;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let brightPixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        if ((data[i] ?? 0) > 200 && (data[i + 1] ?? 0) > 200 && (data[i + 2] ?? 0) > 200) {
          brightPixels++;
        }
      }
      return brightPixels > 20;
    });
    expect(hasVisibleStrokes).toBe(true);
  });

  test('Large print: ~140% text scale, growing >= 48px buttons, no clipped text or overflow at 384x832', async ({
    page,
  }) => {
    await toggleSettingsSwitch(page, /^Large print$/i);

    for (const screen of SCREENS) {
      await navigateToScreen(page, screen);
      await expect(page.locator('html')).toHaveClass(/gt-large-print/);
      await expect.poll(() => horizontalOverflow(page)).toBe(0);
      expect(await controlProblems(page), `${screen} controlProblems`).toEqual([]);
      expect(await clippedTextControls(page), `${screen} clippedTextControls`).toEqual([]);

      const rootFontSize = await page.evaluate(() =>
        parseFloat(getComputedStyle(document.documentElement).fontSize),
      );
      expect(rootFontSize).toBeGreaterThanOrEqual(22);
    }
  });

  test('respects OS prefers-contrast: more initially only when no saved choice exists', async ({
    page,
  }) => {
    await page.emulateMedia({ contrast: 'more' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/gt-high-contrast/);

    // Explicit switch off saves "false" and overrides OS prefers-contrast: more across reloads
    await page.getByRole('button', { name: /Ghost Touch.*begin/i }).click();
    await page.getByRole('button', { name: /Settings:/i }).click();
    const sw = page.getByRole('dialog').getByRole('switch', { name: /^High contrast$/i });
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('html')).not.toHaveClass(/gt-high-contrast/);

    await page.reload();
    await expect(page.locator('html')).not.toHaveClass(/gt-high-contrast/);
  });
});
