import { useCallback, useId, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode, RefObject } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import type { ReaderComponent } from "./lazy-pages.tsx";
import { ArrivalsContext, useNewArrivals } from "./place-arrival.ts";
import { Placed } from "./ReaderPlaced.tsx";
import { Placeholder } from "./ReaderPlaceholder.tsx";
import { anchorAt, scrollToAnchor } from "./reading-place.ts";
import type { Anchor } from "./reading-place.ts";
import { SharedItem } from "./SharedItem.tsx";
import type { SheetNav } from "./Sheet.tsx";
import type { Announcement as AnnouncementState } from "./use-announcement.ts";
import type { RetryOpened } from "./use-list-actions.ts";
import { useHeldPanelState } from "./use-panel.ts";
import type { ReaderControls } from "./use-reader-controls.ts";
import type { Look } from "./use-root.ts";

function CoveringItem({
  id,
  look,
  children,
}: Readonly<{ id: number; look: Look; children: ReactNode }>) {
  if (look.reader === "pane") return children;

  return (
    <SharedItem key={id} id={id} grid={look.settings.layout === "grid"}>
      {children}
    </SharedItem>
  );
}

function useExpandableReader(slot: RefObject<HTMLDivElement | null>, look: Readonly<Look>) {
  const { expand: requestPage } = look;
  const expanding = useRef<{ passage: Anchor | null } | null>(null);
  const expand = useCallback(() => {
    const element = slot.current;
    if (element === null) return;
    expanding.current = { passage: anchorAt(element) };
    requestPage();
  }, [requestPage, slot]);

  useLayoutEffect(() => {
    const saved = expanding.current;
    const element = slot.current;
    if (look.reader !== "page" || element === null || saved === null) return;
    expanding.current = null;
    element.querySelector<HTMLElement>(".rd-title")?.focus({ preventScroll: true });
    if (saved.passage !== null) scrollToAnchor(element, saved.passage);
  }, [look.reader, slot]);

  return useMemo(() => ({ ...look, expand }), [look, expand]);
}

export function ReaderPane({
  reader: Reader,
  item,
  controls,
  nav,
  look,
  tryAgain,
  announcement,
}: Readonly<{
  reader: ReaderComponent | null;
  item: Item | null;
  controls: ReaderControls;
  nav: SheetNav;
  look: Look;
  tryAgain: RetryOpened;
  announcement: AnnouncementState;
}>) {
  const slot = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const readerLook = useExpandableReader(slot, look);
  const arrivals = useNewArrivals();
  const panel = useHeldPanelState(item === null ? null : String(item.id));

  if (item === null || Reader === null) return <Placeholder />;

  const reader = (
    <div ref={slot} className="reader-slot">
      <Reader
        key={item.id}
        item={item}
        slot={slot}
        controls={controls}
        look={readerLook}
        titleId={titleId}
        panel={panel}
        tryAgain={tryAgain}
      />
    </div>
  );

  return (
    <ArrivalsContext value={arrivals}>
      <Placed place={look.reader} titleId={titleId} nav={nav} announcement={announcement}>
        <CoveringItem id={item.id} look={look}>
          {reader}
        </CoveringItem>
      </Placed>
    </ArrivalsContext>
  );
}
