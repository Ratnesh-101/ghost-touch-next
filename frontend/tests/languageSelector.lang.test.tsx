// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LanguageSelector } from '../src/components/LanguageSelector';
import type { Drivers } from '../src/drivers';

// LanguageSelector only calls drivers.speech.speak on click, so render-time tests need no drivers.
const drivers = {} as unknown as Drivers;

describe('LanguageSelector language tagging', () => {
  it('tags each native-script label with its own BCP-47 lang attribute', () => {
    const html = renderToStaticMarkup(createElement(LanguageSelector, { drivers }));

    expect(html).toMatch(/<span class="gt-lang-selector__native" lang="en-IN">English<\/span>/);
    expect(html).toMatch(/<span class="gt-lang-selector__native" lang="hi-IN">हिन्दी<\/span>/);
    expect(html).toMatch(/<span class="gt-lang-selector__native" lang="gu-IN">ગુજરાતી<\/span>/);
  });

  it('tags the English name span as en-IN', () => {
    const html = renderToStaticMarkup(createElement(LanguageSelector, { drivers }));

    expect(html.match(/gt-lang-selector__english" lang="en-IN"/g)?.length).toBe(3);
  });

  it('keeps the existing accessible names', () => {
    const html = renderToStaticMarkup(createElement(LanguageSelector, { drivers }));

    expect(html).toContain('aria-label="English"');
    expect(html).toContain('aria-label="Hindi (हिन्दी)"');
    expect(html).toContain('aria-label="Gujarati (ગુજરાતી)"');
  });
});
