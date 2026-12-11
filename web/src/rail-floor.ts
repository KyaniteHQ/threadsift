import { SETTINGS } from "../../design/system/settings-table.ts";

const LOOK_ATTRIBUTES = SETTINGS.map((row) => row.attribute);

const GROUP = ".lib-side .fl-src";
const ROW = ".fl-row";

function oneLineWidth(control: HTMLElement): number {
  control.style.width = "max-content";

  const width = control.getBoundingClientRect().width;

  control.style.removeProperty("width");

  return width;
}

function railFloorOf(group: HTMLElement): number {
  const side = group.closest<HTMLElement>(".lib-side");
  const room = group.getBoundingClientRect().width;
  const edges = side === null ? 0 : side.getBoundingClientRect().width - room;
  const rows = [...group.querySelectorAll<HTMLElement>(ROW)].map((row) => oneLineWidth(row));

  return Math.ceil(Math.max(0, ...rows) + edges);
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
    const control = lib.querySelector<HTMLElement>(GROUP);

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
  const room = new ResizeObserver(() => {
    changed(true);
  });
  const stop = new AbortController();
  const side = lib.querySelector(".lib-side");

  if (side !== null) {
    content.observe(side, { subtree: true, childList: true, characterData: true });
    looks.observe(side, { subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
    room.observe(side);
  }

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
    room.disconnect();
    looks.disconnect();
  };
}
