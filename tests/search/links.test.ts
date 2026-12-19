/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createTidalLink } from '../../src/search/links';

let opened: string[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(window, 'open').mockReturnValue(null);
  opened = [];
  const click = HTMLAnchorElement.prototype.click;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    if (this.href.startsWith('tidal:')) opened.push(this.href);
    else click.call(this);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('opens the app, then tidal.com if nothing took over', () => {
  createTidalLink('track', '123', 'Teardrop').click();
  expect(opened).toEqual(['tidal://track/123']);
  expect(window.open).not.toHaveBeenCalled();
  vi.advanceTimersByTime(600);
  expect(window.open).toHaveBeenCalledWith('https://tidal.com/track/123', '_blank', 'noopener,noreferrer');
});

it('stays off the web when the app takes focus', () => {
  createTidalLink('artist', '123', 'Massive Attack').click();
  window.dispatchEvent(new Event('blur'));
  vi.advanceTimersByTime(600);
  expect(window.open).not.toHaveBeenCalled();
});

it('escapes IDs and text', () => {
  const link = createTidalLink('track', '../x"><img>', '<img src=x>');
  expect(link.href).toBe('https://tidal.com/track/..%2Fx%22%3E%3Cimg%3E');
  expect(link.children).toHaveLength(0);
  expect(link.textContent).toBe('<img src=x>');
});
