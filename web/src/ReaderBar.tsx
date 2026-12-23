import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { LIBRARY_PATH } from "./address.ts";
import { BackControl } from "./BackControl.tsx";
import type { BarMode, BarSteps } from "./bar-fit.ts";
import { useRoute } from "./navigate-context.ts";
import { pageNameAt } from "./pages.ts";
import { ReaderActions } from "./ReaderActions.tsx";
import { followProgress } from "./reading-progress.ts";
import type { SideForm } from "./side-column.ts";
import { useBarFit } from "./use-bar-fit.ts";
import type { PanelState } from "./use-panel.ts";
import type { ReaderControls } from "./use-reader-controls.ts";
import type { Look } from "./use-root.ts";

const STEPS: Readonly<Record<BarMode, BarSteps>> = {
  page: [
    { labels: true, back: "label", comments: "full", gaps: "normal" },
    { labels: false, back: "short", comments: "short", gaps: "normal" },
    { labels: false, back: "short", comments: "count", gaps: "normal" },
    { labels: false, back: "icon", comments: "count", gaps: "normal" },
  ],
  phone: [
    { labels: false, back: "icon", comments: "short", gaps: "normal" },
    { labels: false, back: "icon", comments: "count", gaps: "normal" },
    { labels: false, back: "icon", comments: "count", gaps: "tight" },
    { labels: false, back: "icon", comments: "digits", gaps: "tight" },
    { labels: false, back: "icon", comments: "none", gaps: "tight" },
  ],
};

function fitSignature(
  { id, commentCount }: Readonly<Item>,
  { steps }: ReaderControls,
  look: Look,
  { beside, contentsShown, commentsListed }: Readonly<SideForm>,
  page: string,
): string {
  return [
    id,
    commentCount?.shown,
    commentCount?.total,
    look.phone,
    JSON.stringify(look.settings),
    steps.previous,
    steps.next,
    beside,
    contentsShown,
    commentsListed,
    page,
  ].join("|");
}

function useProgress(bar: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = bar.current;
    const slot = element?.closest<HTMLElement>(".reader-slot") ?? null;

    return element === null || slot === null ? undefined : followProgress(slot, element);
  }, [bar]);
}

export function ReaderBar({
  item,
  controls,
  look,
  panel,
  side,
}: Readonly<{
  item: Item;
  controls: ReaderControls;
  look: Look;
  panel: PanelState;
  side: SideForm;
}>) {
  const bar = useRef<HTMLDivElement>(null);
  const { back } = useRoute();
  const page = pageNameAt(back ?? LIBRARY_PATH);

  useBarFit(
    bar,
    STEPS[look.phone ? "phone" : "page"],
    fitSignature(item, controls, look, side, page),
  );
  useProgress(bar);

  return (
    <div ref={bar} className="rd-bar">
      <BackControl page={page} close={controls.close} />
      <ReaderActions item={item} controls={controls} look={look} panel={panel} side={side} />
      <i className="rd-progress" aria-hidden="true" />
    </div>
  );
}
