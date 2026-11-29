import { SETTINGS } from "../../design/system/settings-table.ts";
import { pixelsOf } from "./css-length.ts";

const LOOK_ATTRIBUTES = SETTINGS.map((row) => row.attribute);
const EDGES = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"] as const;

function scrollbarWidth(): number {
  const probe = document.createElement("div");

  probe.style.cssText =
    "position: absolute; visibility: hidden; width: 100px; height: 100px; overflow: scroll";
  document.body.append(probe);

  const width = probe.offsetWidth - probe.clientWidth;

  probe.remove();

  return width;
}

function oneLineWidth(control: HTMLElement): number {
  control.style.width = "max-content";

  const width = control.getBoundingClientRect().width;

  control.style.removeProperty("width");

  return width;
}

function edgesOf(side: HTMLElement): number {
  const style = getComputedStyle(side);

  return EDGES.reduce((sum, edge) => sum + (pixelsOf(style[edge]) ?? 0), 0);
}

function railFloorOf(control: HTMLElement, scrollbar: number): number {
  const side = control.closest<HTMLElement>(".lib-side");

  return Math.ceil(oneLineWidth(control) + (side === null ? 0 : edgesOf(side)) + scrollbar);
}

interface Measured {
  readonly control: HTMLElement;
  readonly text: string;
  readonly floor: number;
}

export class RailFloor {
  #measured: Measured | null = null;
  #scrollbar: number | null = null;

  get floor(): number | null {
    return this.#measured?.floor ?? null;
  }

  forget(): void {
    this.#measured = null;
  }

  update(lib: HTMLElement, reread: boolean): boolean {
    const before = this.#measured;
    const control = lib.querySelector<HTMLElement>(".lib-side .fl-seg");

    if (control === null) {
      this.#measured = null;
    } else if (reread || before?.control !== control || before.text !== control.textContent) {
      this.#scrollbar = reread || this.#scrollbar === null ? scrollbarWidth() : this.#scrollbar;
      this.#measured = {
        control,
        text: control.textContent,
        floor: railFloorOf(control, this.#scrollbar),
      };
    }

    return this.floor !== (before?.floor ?? null);
  }
}

export function watchRailFloor(
  lib: HTMLElement,
  app: HTMLElement,
  changed: (reread: boolean) => void,
): () => void {
  const content = new MutationObserver(() => {
    changed(false);
  });
  const looks = new MutationObserver(() => {
    changed(true);
  });
  const stop = new AbortController();
  const side = lib.querySelector(".lib-side");

  if (side !== null) content.observe(side, { subtree: true, childList: true, characterData: true });

  looks.observe(app, { attributes: true, attributeFilter: LOOK_ATTRIBUTES });
  document.fonts.addEventListener(
    "loadingdone",
    () => {
      changed(true);
    },
    { signal: stop.signal },
  );
  window.addEventListener(
    "resize",
    () => {
      changed(true);
    },
    { signal: stop.signal },
  );

  return () => {
    stop.abort();
    content.disconnect();
    looks.disconnect();
  };
}
