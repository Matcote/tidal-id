import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const css = fs.readFileSync('content.css', 'utf8');
const searchCss = fs.readFileSync('search/search.css', 'utf8');
const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8')) as {
  web_accessible_resources: { resources: string[]; use_dynamic_url?: boolean }[];
};
const EXTENSION_ORIGIN = 'chrome-extension://__MSG_@@extension_id__/';

describe('content.css asset URLs', () => {
  const urls = [...css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)].map((match) => match[2] ?? '');

  it('loads every asset from the extension, not the host page', () => {
    expect(urls).not.toHaveLength(0);
    for (const url of urls) {
      expect(url.startsWith(EXTENSION_ORIGIN), url).toBe(true);
      expect(fs.existsSync(url.slice(EXTENSION_ORIGIN.length)), url).toBe(true);
    }
  });

  it('only references web-accessible assets', () => {
    const patterns = manifest.web_accessible_resources.flatMap((entry) => entry.resources);
    for (const url of urls) {
      const asset = url.slice(EXTENSION_ORIGIN.length);
      expect(patterns.some((pattern) => path.matchesGlob(asset, pattern)), asset).toBe(true);
    }
  });
});

describe('track row hover', () => {
  const rules = [...searchCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: (match[1] ?? '').split(',').map((selector) => selector.trim()),
    properties: (match[2] ?? '')
      .split(';')
      .map((declaration) => declaration.split(':')[0]?.trim() ?? '')
      .filter(Boolean),
  }));
  const propertiesOf = (selector: string) =>
    rules.filter((rule) => rule.selectors.includes(selector)).flatMap((rule) => rule.properties);

  it('never transitions the row or its blurred artwork, which would repaint the blur while scrolling', () => {
    expect(propertiesOf('.track::before')).toContain('filter');
    for (const selector of ['.track', '.track::before', '.track::after']) {
      expect(propertiesOf(selector), selector).not.toContain('transition');
    }
  });

  it('only highlights the left border on row hover', () => {
    expect(propertiesOf('.track:hover')).toEqual(['border-left-color']);
    expect(propertiesOf('.track:hover::before')).toEqual([]);
    expect(propertiesOf('.track:hover::after')).toEqual([]);
  });
});

describe('search page', () => {
  it('can only be framed through its rotating URL, so sites cannot embed it', () => {
    const entries = manifest.web_accessible_resources.filter(({ resources }) =>
      resources.some((pattern) => path.matchesGlob('search/search.html', pattern)));
    expect(entries).toHaveLength(1);
    expect(entries[0]!.use_dynamic_url).toBe(true);
  });
});
