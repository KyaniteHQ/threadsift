import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import type { BarMode, BarSteps } from "./bar-fit.ts";
import { Icon } from "./Icon.tsx";
import { useRoute } from "./navigate-context.ts";
import { pageNameAt } from "./pages.ts";
import { leaveOf } from "./reader-text.ts";
import { ReaderActions } from "./ReaderActions.tsx";
import { followProgress } from "./reading-progress.ts";
import type { SideForm } from "./side-column.ts";
import { useBarFit } from "./use-bar-fit.ts";
import type { PanelState } from "./use-panel.ts";
import type { ReaderControls } from "./use-reader-controls.ts";
import type { Look } from "./use-root.ts";

const STEPS: Readonly<Record<BarMode, BarSteps>> = {
  pane: [
    { labels: true, back: "label", comments: "full", gaps: "normal" },
    { labels: false, back: "label", comments: "short", gaps: "normal" },
    { labels: false, back: "label", comments: "count", gaps: "normal" },
  ],
  page: [
    { labels: true, back: "label", comments: "full", gaps: "normal" },
    { labels: false, back: "short", comments: "short", gaps: "normal" },
    { labels: false, back: "short", comments: "count", gaps: "normal" },
    { labels: false, back: "icon", comments: "count", gaps: "normal" },
  ],
  sheet: [
    { labels: true, back: "label", comments: "full", gaps: "normal" },
    { labels: false, back: "label", comments: "short", gaps: "normal" },
    { labels: false, back: "label", comments: "count", gaps: "normal" },
    { labels: false, back: "icon", comments: "count", gaps: "normal" },
  ],
  phone: [
    { labels: false, back: "icon", comments: "short", gaps: "normal" },
    { labels: false, back: "icon", comments: "count", gaps: "normal" },
    { labels: false, back: "icon", comments: "count", gaps: "tight" },
    { labels: false, back: "icon", comments: "digits", gaps: "tight" },
  ],
};

function fitSignature(
  item: Readonly<Item>,
  mode: BarMode,
  settingsKey: string,
  { beside, contentsShown, commentsListed }: Readonly<SideForm>,
  leave: string,
): string {
  const { id, commentCount } = item;

  return [
    id,
    commentCount?.shown,
    commentCount?.total,
    mode,
    settingsKey,
    beside,
    contentsShown,
    commentsListed,
    leave,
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
  const { mode, settingsKey, close } = controls;
  const bar = useRef<HTMLDivElement>(null);
  const { back } = useRoute();
  const leave = leaveOf(
    mode === "sheet",
    look.settings.layout === "grid",
    back === null ? null : pageNameAt(back),
  );

  useBarFit(bar, STEPS[mode], fitSignature(item, mode, settingsKey, side, leave.long));
  useProgress(bar);

  return (
    <div ref={bar} className="rd-bar">
      {mode === "pane" ? null : (
        <button type="button" className="btn btn-plain rd-back" onClick={close}>
          <Icon name={leave.icon} className="ic" />
          <span className="rd-back-long">{leave.long}</span>
          <span className="rd-back-short" hidden>
            {leave.short}
          </span>
        </button>
      )}
      <ReaderActions item={item} controls={controls} look={look} panel={panel} side={side} />
      <i className="rd-progress" aria-hidden="true" />
    </div>
  );
}
