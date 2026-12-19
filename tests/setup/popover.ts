// jsdom has no popovers. This covers opening and closing; placement and light dismiss are the browser's.
export {};

const open = new WeakSet<Element>();
const matches = Element.prototype.matches;

Object.assign(HTMLElement.prototype, {
  showPopover(this: HTMLElement) { open.add(this); },
  hidePopover(this: HTMLElement) { open.delete(this); },
});
Element.prototype.matches = function (selector: string) {
  return selector === ':popover-open' ? open.has(this) : matches.call(this, selector);
};
