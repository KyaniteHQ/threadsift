import { PaneDrag, POINTER_EVENTS, type Start } from "./pane-drag.ts";
import {
  PANE_WIDTHS_KEY,
  type Pane,
  type PaneBounds,
  type Saved,
  type Tokens,
  type Widths,
  boundsOf,
  drawnWidths,
  keyedWidth,
  rangeOf,
  readSaved,
  readTokens,
  widthOf,
  writeSaved,
} from "./pane-widths.ts";
import { RailFloor, watchRailFloor } from "./rail-floor.ts";
import { paneWidthText } from "./text.ts";

const PANES = ["rail", "list"] as const;
const WIDTH_TOKENS: Readonly<Record<Pane, string>> = { rail: "--rail-w", list: "--list-w" };
const NO_WIDTHS: Widths = { rail: 0, list: 0 };
const NOTHING_SAVED: Saved = { rail: null, list: null };

interface Mounted {
  readonly lib: HTMLElement;
  readonly app: HTMLElement;
  readonly tokens: Tokens;
}

export class PaneSplits {
  readonly #handles = new Map<Pane, HTMLElement>();
  readonly #floor = new RailFloor();
  readonly #drag = new PaneDrag({
    app: () => this.#mounted?.app ?? null,
    drawn: (pane) => this.#drawn[pane],
    saved: (pane) => this.#saved[pane],
    show: (pane, wanted) => {
      this.#setSaved(pane, this.#widthFor(pane, wanted));
    },
    settle: (pane, start, commit) => {
      this.#settle(pane, start, commit);
    },
  });
  #mounted: Mounted | null = null;
  #saved = NOTHING_SAVED;
  #drawn = NO_WIDTHS;

  mount(lib: HTMLElement): () => void {
    const app = lib.closest<HTMLElement>(".app");
    const tokens = readTokens();

    if (app === null || tokens === null) return () => {};

    this.#mounted = { lib, app, tokens };
    this.#saved = readSaved(tokens);
    this.#measure(true);

    const resizes = new ResizeObserver(() => {
      this.#reread();
      this.#apply();
    });
    const unwatch = watchRailFloor(lib, app, (reread) => {
      this.#measure(reread);
    });
    const stop = new AbortController();

    window.addEventListener(
      "storage",
      (event) => {
        if (event.key === PANE_WIDTHS_KEY) this.#adopt();
      },
      { signal: stop.signal },
    );
    resizes.observe(lib);

    return () => {
      this.#drag.end(true);
      stop.abort();
      unwatch();
      resizes.disconnect();
      app.style.removeProperty(WIDTH_TOKENS.rail);
      app.style.removeProperty(WIDTH_TOKENS.list);
      this.#mounted = null;
      this.#floor.forget();
    };
  }

  attach(handle: HTMLElement, pane: Pane): () => void {
    const pointer = (event: PointerEvent): void => {
      if (event.type === "pointerdown") this.#measure(true);

      this.#drag.pointer(handle, pane, event);
    };
    const key = (event: KeyboardEvent): void => {
      this.#press(pane, event);
    };
    const reset = (): void => {
      this.#reset(pane);
    };
    const focus = (): void => {
      this.#measure(true);
    };

    for (const type of POINTER_EVENTS) handle.addEventListener(type, pointer);

    handle.addEventListener("keydown", key);
    handle.addEventListener("dblclick", reset);
    handle.addEventListener("focus", focus);
    this.#handles.set(pane, handle);
    this.#apply();

    return () => {
      if (this.#drag.active === pane) this.#drag.end(true);

      for (const type of POINTER_EVENTS) handle.removeEventListener(type, pointer);

      handle.removeEventListener("keydown", key);
      handle.removeEventListener("dblclick", reset);
      handle.removeEventListener("focus", focus);
      this.#handles.delete(pane);
      this.#apply();
    };
  }

  #reread(): void {
    const tokens = readTokens();

    if (this.#mounted !== null && tokens !== null) this.#mounted = { ...this.#mounted, tokens };
  }

  #bounds(mounted: Mounted): PaneBounds {
    return boundsOf(mounted.tokens, this.#floor.floor ?? 0);
  }

  #measure(reread: boolean): void {
    if (this.#mounted !== null && this.#floor.update(this.#mounted.lib, reread)) this.#apply();
  }

  #apply(): void {
    if (this.#mounted === null) return;

    const { lib, app } = this.#mounted;
    const bounds = this.#bounds(this.#mounted);
    const drawn = drawnWidths(this.#saved, bounds, lib.clientWidth);
    this.#drawn = drawn;

    for (const pane of PANES) {
      app.style.setProperty(WIDTH_TOKENS[pane], `${String(drawn[pane])}px`);
      const handle = this.#handles.get(pane);

      if (handle === undefined) continue;

      const range = rangeOf(pane, bounds, lib.clientWidth, drawn.rail);
      handle.hidden = pane === "rail" && this.#floor.floor === null;
      handle.setAttribute("aria-valuenow", String(drawn[pane]));
      handle.setAttribute("aria-valuetext", paneWidthText(drawn[pane]));
      handle.setAttribute("aria-valuemin", String(range.min));
      handle.setAttribute("aria-valuemax", String(range.max));
    }
  }

  #adopt(): void {
    if (this.#mounted === null || this.#drag.active !== null) return;

    this.#saved = readSaved(this.#mounted.tokens);
    this.#apply();
  }

  #widthFor(pane: Pane, wanted: number): number {
    if (this.#mounted === null) return this.#drawn[pane];

    const room = this.#mounted.lib.clientWidth;

    return widthOf(pane, wanted, this.#bounds(this.#mounted), room, this.#drawn.rail);
  }

  #setSaved(pane: Pane, width: number | null): void {
    this.#saved = { ...this.#saved, [pane]: width };
    this.#apply();
  }

  #settle(pane: Pane, start: Readonly<Start>, commit: boolean): void {
    if (commit && this.#drawn[pane] !== start.width) {
      writeSaved(pane, this.#saved[pane]);
    } else {
      this.#setSaved(pane, start.saved);
    }
  }

  #press(pane: Pane, event: KeyboardEvent): void {
    const modified = event.altKey || event.ctrlKey || event.metaKey;

    if (this.#mounted === null || this.#drag.active !== null || modified) return;

    if (event.key === "Enter") {
      event.preventDefault();
      this.#reset(pane);

      return;
    }

    this.#measure(true);

    const room = this.#mounted.lib.clientWidth;
    const range = rangeOf(pane, this.#bounds(this.#mounted), room, this.#drawn.rail);
    const wanted = keyedWidth(event, this.#drawn[pane], range);

    if (wanted === null) return;

    event.preventDefault();

    const width = this.#widthFor(pane, wanted);

    if (width === this.#drawn[pane]) return;

    this.#setSaved(pane, width);
    writeSaved(pane, width);
  }

  #reset(pane: Pane): void {
    if (this.#mounted === null || this.#drag.active !== null || this.#saved[pane] === null) return;

    this.#setSaved(pane, null);
    writeSaved(pane, null);
  }
}
