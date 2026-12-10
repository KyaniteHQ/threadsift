import { pixelsOf } from "./css-length.ts";

const PARTS = ".rd-back, .rd-hint, .rd-cm, .look-btn, .rd-act";
const TOLERANCE = 0.5;
const ROUNDING = 1;

function barOverflows(bar: HTMLElement): boolean {
  const box = bar.getBoundingClientRect();
  const style = getComputedStyle(bar);
  const left = box.left + (pixelsOf(style.paddingLeft) ?? 0) - TOLERANCE;
  const right = box.right - (pixelsOf(style.paddingRight) ?? 0) + TOLERANCE;
  let previousRight: number | null = null;

  for (const part of bar.querySelectorAll<HTMLElement>(PARTS)) {
    const edge = part.getBoundingClientRect();

    if (edge.width > 0) {
      const outside = edge.left < left || edge.right > right;
      const cut = part.scrollWidth > part.clientWidth + ROUNDING;
      const overlaps = previousRight !== null && edge.left < previousRight - TOLERANCE;

      if (outside || cut || overlaps) return true;

      previousRight = edge.right;
    }
  }

  return false;
}

export type BarMode = "pane" | "page" | "sheet" | "phone";

interface BarStep {
  readonly hint: boolean;
  readonly labels: boolean;
  readonly back: "label" | "short" | "icon";
  readonly comments: "full" | "short" | "count" | "digits";
  readonly gaps: "normal" | "tight";
}

export type BarSteps = readonly [BarStep, ...Array<BarStep>];

function setHidden(bar: HTMLElement, selector: string, hidden: boolean): void {
  const part = bar.querySelector<HTMLElement>(selector);

  if (part !== null) part.hidden = hidden;
}

function applyStep(bar: HTMLElement, step: Readonly<BarStep>): void {
  bar.classList.toggle("icons", !step.labels);
  bar.querySelector(".rd-back")?.classList.toggle("bare", step.back === "icon");
  setHidden(bar, ".rd-back-short", step.back !== "short");
  setHidden(bar, ".rd-back-long", step.back === "short");
  setHidden(bar, ".rd-hint", !step.hint);
  bar.classList.toggle("tight", step.gaps === "tight");
  bar.querySelector(".rd-cm")?.classList.toggle("full", step.comments === "full");
  setHidden(bar, ".rd-cm-full", step.comments !== "full");
  setHidden(bar, ".rd-cm-short", step.comments !== "short");
  bar.querySelector(".rd-cm")?.classList.toggle("digits", step.comments === "digits");
  setHidden(bar, ".rd-cm-count", step.comments !== "count" && step.comments !== "digits");
}

export function fitBar(bar: HTMLElement, steps: BarSteps): BarStep {
  let chosen = steps[0];

  applyStep(bar, chosen);

  for (const step of steps.slice(1)) {
    if (!barOverflows(bar)) break;

    chosen = step;
    applyStep(bar, chosen);
  }

  return chosen;
}
