import { afterAll, beforeAll } from "vitest";

import { NOTHING } from "../src/core/contract/nothing.ts";
import { keptGlobals } from "./kept-globals.ts";
import { drawn, reactPage } from "./react-page.ts";

const RECT = { x: 0, y: 0, top: 0, left: 0, right: 9, bottom: 9, width: 9, height: 9 } as const;

const STYLE = { overflowX: "visible", overflowY: "visible", marginTop: "0px", marginBottom: "0px" };

const WATCHER = { observe: NOTHING, unobserve: NOTHING, disconnect: NOTHING };

class WholeText {
  readonly startOffset = 0;
  readonly endOffset: number;
  readonly startContainer: Text;
  readonly endContainer: Text;
  readonly commonAncestorContainer: Text;

  constructor(text: Text) {
    this.startContainer = text;
    this.endContainer = text;
    this.commonAncestorContainer = text;
    this.endOffset = text.data.length;
  }

  readonly toString = () => this.startContainer.data;
  readonly cloneRange = () => new WholeText(this.startContainer);
  readonly intersectsNode = (node: Node) => node === this.startContainer;
  readonly getBoundingClientRect = () => RECT;
  readonly getClientRects = () => [RECT];
}

const MISSING = {
  Range: WholeText,
  ResizeObserver: function Watcher() {
    return WATCHER;
  },
  matchMedia: () => ({ matches: false }),
  getComputedStyle: () => STYLE,
  requestAnimationFrame: (draw: (at: number) => void) => setTimeout(draw, 0, 0),
  cancelAnimationFrame: clearTimeout,
};

const OF_WINDOW = ["Element", "HTMLElement", "HTMLButtonElement", "Node", "Text"] as const;

export function popupPage() {
  const page = reactPage();
  const restore = keptGlobals([...OF_WINDOW, ...Object.keys(MISSING)]);
  const open = new WeakSet<HTMLElement>();
  let range: WholeText | null = null;
  let elements: object = {};

  const selection = {
    get rangeCount() {
      return range === null ? 0 : 1;
    },
    get isCollapsed() {
      return range === null;
    },
    getRangeAt: () => range,
    addRange: (next: WholeText) => {
      range = next;
    },
    removeAllRanges: () => {
      range = null;
    },
  };

  const getSelection = () => selection;

  const onElement = {
    getBoundingClientRect: () => RECT,
    getClientRects: () => [RECT],
    attachEvent: NOTHING,
    detachEvent: NOTHING,
    scrollIntoView: NOTHING,
    showPopover(this: HTMLElement) {
      open.add(this);
    },
    matches(this: HTMLElement, selector: string) {
      return selector === ":popover-open"
        ? open.has(this)
        : window.Element.prototype.matches.call(this, selector);
    },
    focus(this: HTMLElement) {
      Object.assign(document, { activeElement: this });
      this.dispatchEvent(new window.Event("focusin", { bubbles: true }));
    },
  };

  const shownText = {
    configurable: true,
    set(this: HTMLTextAreaElement, text: string) {
      this.textContent = text;
    },
  };

  beforeAll(() => {
    Object.defineProperty(window.HTMLTextAreaElement.prototype, "defaultValue", shownText);
    for (const name of OF_WINDOW) Object.assign(globalThis, { [name]: window[name] });
    Object.assign(globalThis, MISSING);
    elements = Object.assign(window.HTMLElement.prototype, onElement);
    Object.assign(document, { activeElement: document.body, getSelection });
    Object.assign(document.defaultView ?? window, { getSelection });
  });

  afterAll(() => {
    for (const name of Object.keys(onElement)) Reflect.deleteProperty(elements, name);
  });
  afterAll(restore);

  return {
    page,
    select: (text: Text) => {
      range = new WholeText(text);
      document.dispatchEvent(new window.Event("selectionchange"));
    },
  };
}

export async function click(on: Element | null): Promise<void> {
  on?.dispatchEvent(new window.Event("click", { bubbles: true, cancelable: true }));
  await drawn();
}

export async function pressKey(on: Element | null, key: string, repeat = false): Promise<void> {
  const press = new window.Event("keydown", { bubbles: true, cancelable: true });

  on?.dispatchEvent(Object.assign(press, { key, repeat }));

  if (key === "Enter" && on instanceof HTMLButtonElement && !press.defaultPrevented) {
    await click(on);
  }

  await drawn();
}
