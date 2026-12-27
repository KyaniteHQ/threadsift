import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import { readingStateOf } from "../../../src/core/contract/item-contract.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { READING_PROGRESS_MAX } from "../../../src/core/contract/reading-progress.ts";
import type { ReadingProgress } from "../../../src/core/contract/reading-progress.ts";
import { READ_DEADLINE_MS } from "../base/calls.ts";
import { useLatest } from "../base/use-latest.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import type { ProgressSender } from "../store/progress-sender.ts";
import type { DetailState } from "./detail-state.ts";
import { watchOwnerScroll } from "./owner-scroll.ts";
import type { Movement } from "./owner-scroll.ts";
import { useArrival } from "./place-arrival.ts";
import type { Arrival } from "./place-arrival.ts";
import { anchorAt, keepPlace, placeOf, progressAt, scrollToAnchor } from "./reading-place.ts";
import type { PlaceOwner } from "./reading-place.ts";
import { fitsOnScreen } from "./reading-progress.ts";
import { recordsOf } from "./reading-record.ts";
import type { ReadingRecord } from "./reading-record.ts";

const SAVE_DELAY_MS = 400;

function restorePlace(slot: HTMLElement, owner: PlaceOwner): void {
  const anchor = placeOf(owner);

  if (anchor !== null) scrollToAnchor(slot, anchor);
}

function ownedProgress(slot: HTMLElement, movement: Movement): ReadingProgress | null {
  const percent = progressAt(slot);

  return percent === READING_PROGRESS_MAX && !movement.driven()
    ? READING_PROGRESS_MAX - 1
    : percent;
}

interface VisitPlace {
  readonly keep: () => void;
  readonly restore: () => void;
  readonly placed: () => void;
}

function visitPlace(slot: HTMLElement, owner: PlaceOwner, movement: Movement): VisitPlace {
  let restored = false;
  const placed = (): void => {
    restored = true;
  };

  return {
    keep: () => {
      if (restored || movement.moved()) keepPlace(owner, anchorAt(slot));
    },
    restore: () => {
      if (restored) return;

      if (!movement.moved()) {
        restorePlace(slot, owner);
        movement.placed();
      }

      placed();
    },
    placed,
  };
}

function afterArrival(arrival: Arrival, placed: () => void, restore: () => void): void {
  if (!arrival.waiting()) {
    restore();

    return;
  }

  arrival.whenEnded((how) => {
    if (how === "reached") placed();
    else if (how === "absent") restore();
  });
}

interface Visit {
  readonly slot: HTMLElement;
  readonly movement: Movement;
  readonly arrival: Arrival;
  readonly place: VisitPlace;
  readonly record: ReadingRecord;
}

function followOwner({ slot, movement, arrival, place, record }: Visit, signal: AbortSignal) {
  let timer = 0;

  const follow = (): void => {
    if (arrival.waiting() && movement.moved()) arrival.end("cancelled");
    if (movement.moving()) record.moved(ownedProgress(slot, movement));
  };

  const settle = (): void => {
    follow();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      place.keep();
      record.keep();
    }, SAVE_DELAY_MS);
  };

  const leave = (): void => {
    window.clearTimeout(timer);
    if (movement.unseen()) follow();
    place.keep();
    record.flush();
  };

  slot.addEventListener("scroll", settle, { passive: true, signal });
  window.addEventListener("pagehide", leave, { signal });

  return leave;
}

function watchVisit(
  slot: HTMLElement,
  owner: PlaceOwner,
  arrival: Arrival,
  record: ReadingRecord,
  readable: boolean,
): () => void {
  slot.scrollTop = 0;
  const visit = new AbortController();
  const { signal } = visit;
  const movement = watchOwnerScroll(slot, signal);
  const place = visitPlace(slot, owner, movement);
  const leave = followOwner({ slot, movement, arrival, place, record }, signal);
  let deadline = 0;

  const restore = (): void => {
    if (signal.aborted) return;
    window.clearTimeout(deadline);
    place.restore();
  };

  const fit = (): void => {
    if (!signal.aborted && readable && fitsOnScreen(slot)) record.fits();
  };

  afterArrival(arrival, place.placed, () => {
    if (signal.aborted) return;
    deadline = window.setTimeout(restore, READ_DEADLINE_MS);
    void document.fonts.ready.then(restore);
  });

  void document.fonts.ready.then(fit);

  return () => {
    window.clearTimeout(deadline);
    leave();
    visit.abort();
  };
}

function holdsText({
  postText,
  repository,
  comments,
}: Readonly<Pick<ItemDetail, "postText" | "repository" | "comments">>): boolean {
  return postText !== null || repository !== null || comments.received > 0;
}

export function useReadingPlace(
  slot: RefObject<HTMLElement | null>,
  item: Readonly<Pick<Item, "id" | "revision" | "readToEnd" | "readingProgress">>,
  shown: Readonly<DetailState>,
  progress: ProgressSender,
): void {
  const { id: itemId, revision: listed } = item;
  const arrival = useArrival();
  const database = useLoadedDatabase();
  const revision = shown.status === "ready" ? shown.detail.highlights.revisions.post : null;
  const readable = shown.status === "ready" && holdsText(shown.detail);
  const itemRevision = shown.status === "ready" ? Math.max(listed, shown.detail.revision) : listed;
  const known = useLatest({
    progress,
    itemRevision,
    state: listed === itemRevision ? readingStateOf(item) : null,
  });
  const records = useRef<ReturnType<typeof recordsOf> | null>(null);

  useLayoutEffect(() => {
    records.current = recordsOf(database, itemId, () => known.current.progress);
  }, [database, itemId, known]);

  useLayoutEffect(() => {
    const element = slot.current;
    const open = records.current;

    return element === null || revision === null || open === null
      ? undefined
      : watchVisit(
          element,
          { database, itemId },
          arrival,
          open({
            identity: () => ({ database, revision, itemRevision: known.current.itemRevision }),
            state: () => known.current.state,
          }),
          readable,
        );
  }, [slot, database, itemId, readable, arrival, known, revision]);
}
