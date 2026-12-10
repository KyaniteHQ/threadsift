import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefCallback, RefObject } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import { pixelsOf } from "./css-length.ts";
import { NO_HEADINGS } from "./post-headings.ts";
import type { PostHeading } from "./post-headings.ts";
import type { ReaderPlace } from "./reader-place.ts";
import { NO_CONTENTS, contentsOf } from "./reader-sections.ts";
import type { ContentsView } from "./reader-sections.ts";
import type { DetailState } from "./use-item-detail.ts";

const FIT_WIDTH = "--rd-fit";

export interface SideForm {
  readonly beside: boolean;
  readonly contentsShown: boolean;
  readonly commentsListed: boolean;
}

export type ReportHeadings = (headings: ReadonlyArray<PostHeading>) => void;

export interface SideSlot {
  readonly node: HTMLElement | null;
  readonly beside: boolean;
  readonly contents: ContentsView;
  readonly draw: (drawn: boolean) => void;
  readonly report: ReportHeadings | null;
}

function useSideBeside(col: RefObject<HTMLElement | null>, place: ReaderPlace): boolean {
  const [fits, setFits] = useState(false);

  useLayoutEffect(() => {
    const element = col.current;
    const slot = element?.closest<HTMLElement>(".reader-slot") ?? null;

    if (element === null || slot === null) return NOTHING;

    let watching = true;

    const measure = (): void => {
      if (!watching) return;

      const width = pixelsOf(getComputedStyle(element).getPropertyValue(FIT_WIDTH));
      setFits(width !== null && slot.clientWidth >= width);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    observer.observe(element);
    void document.fonts.ready.then(measure);

    return () => {
      watching = false;
      observer.disconnect();
    };
  }, [col]);

  return fits && place !== "sheet";
}

export interface SideColumn {
  readonly col: RefObject<HTMLDivElement | null>;
  readonly host: RefCallback<HTMLDivElement>;
  readonly side: SideSlot;
  readonly form: SideForm;
}

export function useSideColumn(
  place: ReaderPlace,
  item: Readonly<Item>,
  state: Readonly<DetailState>,
): SideColumn {
  const col = useRef<HTMLDivElement>(null);
  const [node, host] = useState<HTMLDivElement | null>(null);
  const [headings, report] = useState<ReadonlyArray<PostHeading>>(NO_HEADINGS);
  const [drawn, draw] = useState(false);
  const beside = useSideBeside(col, place);

  const contents = useMemo(
    () => (state.status === "ready" ? contentsOf(item, state.detail, headings) : NO_CONTENTS),
    [item, state, headings],
  );

  const side = useMemo<SideSlot>(
    () => ({ node, beside, contents, draw, report: beside ? report : null }),
    [node, beside, contents],
  );

  const contentsShown = beside && drawn && contents.shown;

  return {
    col,
    host,
    side,
    form: { beside, contentsShown, commentsListed: contentsShown && contents.listsComments },
  };
}
