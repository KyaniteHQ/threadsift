import { type RefObject, useEffect, useState } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import { pixelsOf } from "./css-length.ts";

const READING_LINE = 0.2;

const pixels = (length: string): number => pixelsOf(length) ?? 0;

const sectionsOf = (ids: readonly string[]): HTMLElement[] =>
  ids.flatMap((id) => {
    const section = document.querySelector(`#${CSS.escape(id)}`);

    return section instanceof HTMLElement ? [section] : [];
  });

function landing(scroller: HTMLElement, section: HTMLElement): number {
  return (
    pixels(getComputedStyle(scroller).scrollPaddingTop) +
    pixels(getComputedStyle(section).scrollMarginTop)
  );
}

function sectionAt(scroller: HTMLElement, sections: readonly HTMLElement[]): string | null {
  const [first] = sections;

  if (first === undefined) return null;

  const line =
    scroller.getBoundingClientRect().top +
    Math.max(scroller.clientHeight * READING_LINE, landing(scroller, first) + 1);

  return (
    sections.findLast((section) => section.getBoundingClientRect().top <= line)?.id ?? first.id
  );
}

function watchSections(
  scroller: HTMLElement,
  column: Element,
  ids: readonly string[],
  show: (id: string | null) => void,
): () => void {
  let frame = 0;

  const measure = (): void => {
    frame = 0;
    show(sectionAt(scroller, sectionsOf(ids)));
  };

  const schedule = (): void => {
    if (frame === 0) frame = requestAnimationFrame(measure);
  };

  const resized = new ResizeObserver(schedule);
  resized.observe(scroller);
  resized.observe(column);

  scroller.addEventListener("scroll", schedule, { passive: true });
  schedule();

  return () => {
    cancelAnimationFrame(frame);
    resized.disconnect();
    scroller.removeEventListener("scroll", schedule);
  };
}

export function useSectionInView(
  anchor: RefObject<HTMLElement | null>,
  ids: readonly string[],
  ready: boolean,
): string | null {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const scroller = anchor.current?.closest<HTMLElement>(".pg") ?? null;
    const column = anchor.current?.parentElement ?? null;

    if (!ready || scroller === null || column === null) return NOTHING;

    return watchSections(scroller, column, ids, setCurrent);
  }, [anchor, ids, ready]);

  return current;
}
