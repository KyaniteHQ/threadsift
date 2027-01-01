import { useEffect, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { pixelsOf } from "../base/css-length.ts";

const READING_LINE = 0.2;

const SCROLLER = ".reader-slot";
const COLUMN = ".rd-col";

const NATIVE_CURRENT = "a:target-current";

const tracksTargets = CSS.supports(`selector(${NATIVE_CURRENT})`);

function nativeCurrent(nav: HTMLElement, scroller: HTMLElement): string | null {
  if (!tracksTargets || scroller.scrollHeight <= scroller.clientHeight) return null;

  return nav.querySelector(NATIVE_CURRENT)?.getAttribute("href")?.slice(1) ?? null;
}

const pixels = (length: string): number => pixelsOf(length) ?? 0;

export type Located = readonly [key: string, section: HTMLElement];

type Locate = () => ReadonlyArray<Located>;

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
  nav: HTMLElement,
  scroller: HTMLElement,
  column: Element,
  locate: Locate,
  show: (key: string | null) => void,
): () => void {
  let frame = 0;

  const measure = (): void => {
    frame = 0;
    show(nativeCurrent(nav, scroller) ?? sectionAt(scroller, locate()));
  };

  const afterNextFrame = (): void => {
    frame = requestAnimationFrame(measure);
  };

  const schedule = (): void => {
    if (frame === 0) frame = requestAnimationFrame(afterNextFrame);
  };

  const settle = (): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(afterNextFrame);
  };

  const resized = new ResizeObserver(schedule);
  resized.observe(scroller);
  resized.observe(column);

  scroller.addEventListener("scroll", schedule, { passive: true });
  scroller.addEventListener("scrollend", settle);
  schedule();

  return () => {
    cancelAnimationFrame(frame);
    resized.disconnect();
    scroller.removeEventListener("scroll", schedule);
    scroller.removeEventListener("scrollend", settle);
  };
}

export function useSectionInView(
  anchor: RefObject<HTMLElement | null>,
  locate: Locate,
): string | null {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const nav = anchor.current;
    const scroller = nav?.closest<HTMLElement>(SCROLLER) ?? null;
    const column = scroller?.querySelector(COLUMN) ?? null;

    if (nav === null || scroller === null || column === null) return NOTHING;

    return watchSections(nav, scroller, column, locate, setCurrent);
  }, [anchor, locate]);

  return current;
}
