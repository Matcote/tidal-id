/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('@tidal-music/player', () => ({
  bootstrap: vi.fn(),
  setCredentialsProvider: vi.fn(),
  setEventSender: vi.fn(),
  load: vi.fn(),
  play: vi.fn(),
  pause: vi.fn(),
  seek: vi.fn(),
  reset: vi.fn().mockResolvedValue(undefined),
  events: new EventTarget(),
  getAssetPosition: vi.fn(() => 0),
  getPlaybackState: vi.fn(() => 'IDLE'),
}));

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
