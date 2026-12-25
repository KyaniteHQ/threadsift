import { useEffect, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { pixelsOf } from "../base/css-length.ts";

const READING_LINE = 0.2;

interface SectionFrame {
  readonly scroller: string;
  readonly column: string;
}

export const READER_SECTIONS: SectionFrame = {
  scroller: ".reader-slot",
  column: ".rd-col",
};

const pixels = (length: string): number => pixelsOf(length) ?? 0;

export type Located = readonly [key: string, section: HTMLElement];

export type Locate = () => ReadonlyArray<Located>;

function landing(scroller: HTMLElement, section: Element): number {
  return (
    pixels(getComputedStyle(scroller).scrollPaddingTop) +
    pixels(getComputedStyle(section).scrollMarginTop)
  );
}

function atEnd(scroller: HTMLElement): boolean {
  const { scrollTop, clientHeight, scrollHeight } = scroller;

  return scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 1;
}

function sectionAt(scroller: HTMLElement, sections: ReadonlyArray<Located>): string | null {
  const [first] = sections;

  if (first === undefined) return null;

  if (atEnd(scroller)) return (sections.at(-1) ?? first)[0];

  const line =
    scroller.getBoundingClientRect().top +
    Math.max(scroller.clientHeight * READING_LINE, landing(scroller, first[1]) + 1);

  return (
    sections.findLast(([, section]) => section.getBoundingClientRect().top <= line)?.[0] ?? first[0]
  );
}

function watchSections(
  scroller: HTMLElement,
  column: Element,
  locate: Locate,
  show: (key: string | null) => void,
): () => void {
  let frame = 0;

  const measure = (): void => {
    frame = 0;
    show(sectionAt(scroller, locate()));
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
  locate: Locate,
  frame: SectionFrame,
): string | null {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const nav = anchor.current;
    const scroller = nav?.closest<HTMLElement>(frame.scroller) ?? null;
    const column = scroller?.querySelector(frame.column) ?? null;

    if (scroller === null || column === null) return NOTHING;

    return watchSections(scroller, column, locate, setCurrent);
  }, [anchor, locate, frame]);

  return current;
}
