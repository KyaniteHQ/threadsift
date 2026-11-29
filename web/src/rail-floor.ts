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

export function railFloorOf(lib: HTMLElement): number | null {
  const side = lib.querySelector<HTMLElement>(".lib-side");
  const control = side?.querySelector<HTMLElement>(".fl-seg");

  if (side === null || side === undefined || control === null || control === undefined) {
    return null;
  }

  return Math.ceil(oneLineWidth(control) + edgesOf(side) + scrollbarWidth());
}

export function watchRailFloor(
  lib: HTMLElement,
  app: HTMLElement,
  changed: () => void,
): () => void {
  const content = new MutationObserver(changed);
  const looks = new MutationObserver(changed);
  const stop = new AbortController();
  const side = lib.querySelector(".lib-side");

  if (side !== null) content.observe(side, { subtree: true, childList: true, characterData: true });

  looks.observe(app, { attributes: true, attributeFilter: LOOK_ATTRIBUTES });
  document.fonts.addEventListener("loadingdone", changed, { signal: stop.signal });

  return () => {
    stop.abort();
    content.disconnect();
    looks.disconnect();
  };
}
