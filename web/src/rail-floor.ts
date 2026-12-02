import { SETTINGS } from "../../design/system/settings-table.ts";
import { pixelsOf } from "./css-length.ts";

const LOOK_ATTRIBUTES = SETTINGS.map((row) => row.attribute);
const PADDINGS = ["paddingLeft", "paddingRight"] as const;

function oneLineWidth(control: HTMLElement): number {
  control.style.width = "max-content";

  const width = control.getBoundingClientRect().width;

  control.style.removeProperty("width");

  return width;
}

function edgesOf(side: HTMLElement): number {
  const style = getComputedStyle(side);
  const paddings = PADDINGS.reduce((sum, edge) => sum + (pixelsOf(style[edge]) ?? 0), 0);

  return paddings + side.offsetWidth - side.clientWidth;
}

function railFloorOf(control: HTMLElement): number {
  const side = control.closest<HTMLElement>(".lib-side");

  return Math.ceil(oneLineWidth(control) + (side === null ? 0 : edgesOf(side)));
}

interface Measured {
  readonly control: HTMLElement;
  readonly text: string;
  readonly floor: number;
}

export class RailFloor {
  #measured: Measured | null = null;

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
      this.#measured = { control, text: control.textContent, floor: railFloorOf(control) };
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
