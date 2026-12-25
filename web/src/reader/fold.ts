import { pixelsOf } from "../base/css-length.ts";

const FOLD_ROUNDING = 1;

export function exceedsFold(box: HTMLElement): boolean {
  const scroller = box.querySelector<HTMLElement>(".sx");

  if (scroller === null) return false;

  const style = getComputedStyle(scroller);
  const lines = Number(style.getPropertyValue("--code-fold-lines"));
  const height = pixelsOf(style.lineHeight);
  const top = pixelsOf(style.paddingTop);
  const bottom = pixelsOf(style.paddingBottom);

  if (!(lines > 0) || height === null || top === null || bottom === null) return false;

  return scroller.scrollHeight > lines * height + top + bottom + FOLD_ROUNDING;
}
