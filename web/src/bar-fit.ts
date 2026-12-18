import { pixelsOf } from "./css-length.ts";

const PARTS = ".rd-back, .rd-key-hint, .rd-cm, .look-btn, .rd-act";
const TOLERANCE = 0.5;
const ROUNDING = 1;

function barEdges(bar: HTMLElement) {
  const box = bar.getBoundingClientRect();
  const style = getComputedStyle(bar);
  const left = box.left + (pixelsOf(style.paddingLeft) ?? 0) - TOLERANCE;
  const right = box.right - (pixelsOf(style.paddingRight) ?? 0) + TOLERANCE;

  return { left, right };
}

function barOverflows(
  parts: Readonly<NodeListOf<HTMLElement>>,
  { left, right }: Readonly<ReturnType<typeof barEdges>>,
): boolean {
  let previousRight: number | null = null;

  for (const part of parts) {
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

function setHidden(part: HTMLElement | null, hidden: boolean): void {
  if (part !== null && part.hidden !== hidden) part.hidden = hidden;
}

export function fitBar(bar: HTMLElement, steps: BarSteps): BarStep {
  const parts = bar.querySelectorAll<HTMLElement>(PARTS);
  const back = bar.querySelector(".rd-back");
  const short = bar.querySelector<HTMLElement>(".rd-back-short");
  const long = bar.querySelector<HTMLElement>(".rd-back-long");
  const hint = bar.querySelector<HTMLElement>(".rd-key-hint");
  const comments = bar.querySelector(".rd-cm");
  const full = bar.querySelector<HTMLElement>(".rd-cm-full");
  const brief = bar.querySelector<HTMLElement>(".rd-cm-short");
  const count = bar.querySelector<HTMLElement>(".rd-cm-count");

  const apply = (step: Readonly<BarStep>): void => {
    bar.classList.toggle("icons", !step.labels);
    bar.classList.toggle("tight", step.gaps === "tight");
    back?.classList.toggle("bare", step.back === "icon");
    setHidden(short, step.back !== "short");
    setHidden(long, step.back === "short");
    setHidden(hint, !step.hint);
    comments?.classList.toggle("full", step.comments === "full");
    comments?.classList.toggle("digits", step.comments === "digits");
    setHidden(full, step.comments !== "full");
    setHidden(brief, step.comments !== "short");
    setHidden(count, step.comments !== "count" && step.comments !== "digits");
  };

  let chosen = steps[0];
  apply(chosen);
  const edges = barEdges(bar);

  for (const step of steps.slice(1)) {
    if (!barOverflows(parts, edges)) break;

    chosen = step;
    apply(chosen);
  }

  return chosen;
}
