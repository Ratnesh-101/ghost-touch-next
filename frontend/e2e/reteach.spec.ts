import { test, expect } from '@playwright/test';
import { openSampleFromStart } from './support/hostProbe';

test.describe('Reteach full loop on emulated phone', () => {
  test('student draws back -> Send to teacher -> teacher opens #r= -> sends back with note -> student reads note', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    // Force clipboard fallback (disable navigator.share) and record spoken utterances
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
      const spoken: string[] = [];
      (window as unknown as { __gtSpoken?: string[] }).__gtSpoken = spoken;
      const origSpeak = window.speechSynthesis?.speak?.bind(window.speechSynthesis);
      if (window.speechSynthesis) {
        window.speechSynthesis.speak = (utter: SpeechSynthesisUtterance) => {
          spoken.push(utter.text);
          if (origSpeak) {
            try {
              origSpeak(utter);
            } catch {
              // ignore in headless
            }
          }
        };
      }
    });

    await page.goto('/');
    await openSampleFromStart(page, /triangle/i);

    const drawBtn = page.getByTestId('explore-draw-back');
    await expect(drawBtn).toBeVisible();
    await drawBtn.click();

    const canvas = page.locator('canvas.gt-explore__canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const b = box!;

    // Draw a 3-corner shape with one corner shifted
    await page.mouse.move(b.x + b.width * 0.25, b.y + b.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.25, b.y + b.height * 0.75, { steps: 6 });
    await page.mouse.move(b.x + b.width * 0.85, b.y + b.height * 0.75, { steps: 6 });
    await page.mouse.move(b.x + b.width * 0.25, b.y + b.height * 0.25, { steps: 6 });
    await page.mouse.up();

    await page.getByTestId('explore-draw-done').click();

    const sendBtn = page.getByTestId('explore-send-to-teacher');
    await expect(sendBtn).toBeVisible();
    await sendBtn.click();

    const resultLink = await page.evaluate(() => navigator.clipboard.readText());
    expect(resultLink).toContain('#r=');
    const resultHash = resultLink.slice(resultLink.indexOf('#r='));

    // Teacher opens the #r= link
    await page.goto(`/${resultHash}`);
    await expect(page.getByTestId('result-screen')).toBeVisible();
    await expect(page.getByTestId('result-original-svg')).toBeVisible();
    await expect(page.getByTestId('result-student-svg')).toBeVisible();
    await expect(page.getByTestId('result-disclaimer')).toContainText(
      'This compares shape only, not lengths, angles or understanding. It can be wrong.',
    );

    const noteInput = page.getByTestId('result-note-input');
    await noteInput.fill('Check the bottom corner again.');
    await page.getByTestId('result-send-back').click();

    const shareLink = await page.evaluate(() => navigator.clipboard.readText());
    expect(shareLink).toContain('#s=');
    const shareHash = shareLink.slice(shareLink.indexOf('#s='));

    // Student opens the #s= link
    await page.goto(`/${shareHash}`);
    await expect(page.getByTestId('share-gate-note-cue')).toBeVisible();
    const openBtn = page.locator('.gt-share-gate__open-btn');
    await expect(openBtn).toBeVisible();
    await openBtn.click();

    const readNoteBtn = page.locator('.gt-verified-banner__note-btn');
    await expect(readNoteBtn).toBeVisible();
    await readNoteBtn.click();
    await expect(page.locator('.gt-verified-banner__note-text')).toHaveText(
      'Check the bottom corner again.',
    );
    const spokenList = await page.evaluate(
      () => (window as unknown as { __gtSpoken?: string[] }).__gtSpoken ?? [],
    );
    expect(spokenList.some((t) => t.includes('Check the bottom corner again.'))).toBe(true);
  });
});

test.describe('Reteach #r=demo on laptop 1366x768', () => {
  test.use({ viewport: { width: 1366, height: 768 }, isMobile: false, hasTouch: false });

  test('Start has example link, #r=demo shows side-by-side SVGs and Go to start returns to App', async ({
    page,
  }) => {
    await page.goto('/');
    const demoLink = page.getByTestId('start-demo-link');
    await expect(demoLink).toBeVisible();
    await demoLink.click();

    await expect(page.getByTestId('result-screen')).toBeVisible();
    await expect(page.getByTestId('result-demo-badge')).toHaveText('Example. Not a real student.');
    await expect(page.getByTestId('result-heading')).toHaveText('Worth another look');
    await expect(page.getByTestId('result-ring-C')).toBeVisible();

    // Side-by-side check at 1366x768
    const origBox = await page.getByTestId('result-original-svg').boundingBox();
    const studBox = await page.getByTestId('result-student-svg').boundingBox();
    expect(origBox).not.toBeNull();
    expect(studBox).not.toBeNull();
    expect(studBox!.x).toBeGreaterThan(origBox!.x);
    expect(Math.abs(studBox!.y - origBox!.y)).toBeLessThan(30);

    await page.getByTestId('result-go-to-start').click();
    await expect(page.locator('.gt-start-surface')).toBeVisible();
  });
});

test.describe('Demo link visible at 700px width', () => {
  test.use({ viewport: { width: 700, height: 768 }, isMobile: false, hasTouch: false });

  test('Start shows example link at 700px width', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('start-demo-link')).toBeVisible();
  });
});
