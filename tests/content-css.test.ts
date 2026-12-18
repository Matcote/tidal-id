/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('@tidal-music/player', () => import('./setup/player-mock'));

const css = fs.readFileSync('content.css', 'utf8');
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
    const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8')) as {
      web_accessible_resources: { resources: string[] }[];
    };
    const patterns = manifest.web_accessible_resources.flatMap((entry) => entry.resources);
    for (const url of urls) {
      const asset = url.slice(EXTENSION_ORIGIN.length);
      expect(patterns.some((pattern) => path.matchesGlob(asset, pattern)), asset).toBe(true);
    }
  });

  it('expands the extension id when dev mode injects the stylesheet itself', async () => {
    const { rewriteDevCssUrls } = await import('../src/content');
    const rewritten = rewriteDevCssUrls(css);
    expect(rewritten).not.toContain('__MSG_');
    expect(rewritten).toContain(`chrome-extension://${chrome.runtime.id}/fonts/Geist-Variable.woff2`);
  });
});

describe('content.css track row hover', () => {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: (match[1] ?? '').split(',').map((selector) => selector.trim()),
    properties: (match[2] ?? '')
      .split(';')
      .map((declaration) => declaration.split(':')[0]?.trim() ?? '')
      .filter(Boolean),
  }));
  const propertiesOf = (selector: string) =>
    rules.filter((rule) => rule.selectors.includes(selector)).flatMap((rule) => rule.properties);

  it('never transitions the row or its blurred artwork, which would repaint the blur while scrolling', () => {
    expect(propertiesOf('.tidp-track::before')).toContain('filter');
    for (const selector of ['.tidp-track', '.tidp-track::before', '.tidp-track::after']) {
      expect(propertiesOf(selector), selector).not.toContain('transition');
    }
  });

  it('only highlights the left border on row hover', () => {
    expect(propertiesOf('.tidp-track:hover')).toEqual(['border-left-color']);
    expect(propertiesOf('.tidp-track:hover::before')).toEqual([]);
    expect(propertiesOf('.tidp-track:hover::after')).toEqual([]);
  });
});

describe('content.css track links', () => {
  it('keeps the no-wrap of the title and artist lines, which `all: initial` would reset', () => {
    const linkRule = /\.tidp-link \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(linkRule).toContain('all: initial');
    expect(linkRule).toContain('white-space: inherit');
  });
});

describe('results window styles', () => {
  it('loads the shared styles before its own overrides', () => {
    const html = fs.readFileSync('results/results.html', 'utf8');
    const sheets = [...html.matchAll(/rel="stylesheet" href="([^"]+)"/g)].map((match) => match[1]);
    expect(sheets).toEqual(['../content.css', 'results.css']);
  });

  it('only overrides classes the shared styles define', () => {
    const classesIn = (text: string) => new Set(text.match(/\.tidp-[a-z-]+/g));
    const shared = classesIn(css);
    for (const name of classesIn(fs.readFileSync('results/results.css', 'utf8'))) {
      expect(shared.has(name), name).toBe(true);
    }
  });
});
