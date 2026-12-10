import { useEffect, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import { pixelsOf } from "./css-length.ts";
import { elementById } from "./element-by-id.ts";

const READING_LINE = 0.2;

interface SectionFrame {
  readonly scroller: string;
  readonly column: string | null;
  readonly lastAtEnd: boolean;
}

export const PAGE_SECTIONS: SectionFrame = { scroller: ".pg", column: null, lastAtEnd: false };

export const READER_SECTIONS: SectionFrame = {
  scroller: ".reader-slot",
  column: ".rd-main",
  lastAtEnd: true,
};

const pixels = (length: string): number => pixelsOf(length) ?? 0;

export type Located = readonly [key: string, section: HTMLElement];

export type Locate = () => ReadonlyArray<Located>;

export function locateIds(ids: ReadonlyArray<string>): ReadonlyArray<Located> {
  return ids.flatMap((id) => {
    const section = elementById(id);

    return section === null ? [] : [[id, section] as const];
  });
}

function landing(scroller: HTMLElement, section: HTMLElement): number {
  return (
    pixels(getComputedStyle(scroller).scrollPaddingTop) +
    pixels(getComputedStyle(section).scrollMarginTop)
  );
}

function atEnd(scroller: HTMLElement): boolean {
  const { scrollTop, clientHeight, scrollHeight } = scroller;

  return scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 1;
}

function sectionAt(
  scroller: HTMLElement,
  sections: ReadonlyArray<Located>,
  lastAtEnd: boolean,
): string | null {
  const [first] = sections;

  if (first === undefined) return null;

  if (lastAtEnd && atEnd(scroller)) return (sections.at(-1) ?? first)[0];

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
  lastAtEnd: boolean,
  show: (key: string | null) => void,
): () => void {
  let frame = 0;

  const measure = (): void => {
    frame = 0;
    show(sectionAt(scroller, locate(), lastAtEnd));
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
  ready: boolean,
  frame: SectionFrame,
): string | null {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const nav = anchor.current;
    const scroller = nav?.closest<HTMLElement>(frame.scroller) ?? null;
    const column =
      (frame.column === null ? nav?.parentElement : scroller?.querySelector(frame.column)) ?? null;

    if (!ready || scroller === null || column === null) return NOTHING;

    return watchSections(scroller, column, locate, frame.lastAtEnd, setCurrent);
  }, [anchor, locate, ready, frame]);

  return current;
}
