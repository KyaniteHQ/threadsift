import { useLayoutEffect, useMemo } from "react";
import type { RefObject } from "react";

import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { READING_PROGRESS_MAX } from "../../src/core/contract/reading-progress.ts";
import type { ReadingProgress } from "../../src/core/contract/reading-progress.ts";
import { READ_DEADLINE_MS } from "./calls.ts";
import { useLoadedDatabase } from "./database-context.ts";
import { watchOwnerScroll } from "./owner-scroll.ts";
import type { Movement } from "./owner-scroll.ts";
import { useArrival } from "./place-arrival.ts";
import type { Arrival } from "./place-arrival.ts";
import type { ProgressSender } from "./progress-sender.ts";
import { anchorAt, keepPlace, placeOf, progressAt, scrollToAnchor } from "./reading-place.ts";
import type { PlaceOwner } from "./reading-place.ts";
import { fitsOnScreen } from "./reading-progress.ts";
import type { DetailState } from "./use-item-detail.ts";
import { useLatest } from "./use-latest.ts";

const SAVE_DELAY_MS = 400;

type Measured = (percent: ReadingProgress | null) => void;

interface ProgressSink {
  readonly keep: Measured;
  readonly flush: Measured;
  readonly pending: () => boolean;
  readonly reached: () => void;
  readonly owes: () => boolean;
}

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

interface VisitSaves {
  readonly keep: () => void;
  readonly leave: () => void;
  readonly restore: () => void;
  readonly placed: () => void;
  readonly readIfFits: () => void;
}

function visitSaves(
  slot: HTMLElement,
  owner: PlaceOwner,
  movement: Movement,
  sink: ProgressSink,
  readable: boolean,
): VisitSaves {
  let restored = false;
  let sent: ReadingProgress | null | undefined;
  const placed = (): void => {
    restored = true;
  };

  const save = (send: Measured, repeat: boolean): void => {
    const moved = movement.moved();

    if (restored || moved) keepPlace(owner, anchorAt(slot));
    const percent = ownedProgress(slot, movement);

    if (moved && (repeat || sink.owes() || percent !== sent)) {
      sent = percent;
      send(percent);
    }
  };

  return {
    keep: () => {
      save(sink.keep, false);
    },
    leave: () => {
      save(sink.flush, sink.pending());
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
    readIfFits: () => {
      if (!readable || !fitsOnScreen(slot) || sent === READING_PROGRESS_MAX) return;
      sent = READING_PROGRESS_MAX;
      sink.keep(READING_PROGRESS_MAX);
    },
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

function watchVisit(
  slot: HTMLElement,
  owner: PlaceOwner,
  arrival: Arrival,
  sink: ProgressSink,
  readable: boolean,
): () => void {
  slot.scrollTop = 0;
  const visit = new AbortController();
  const { signal } = visit;
  const movement = watchOwnerScroll(slot, signal);
  const saves = visitSaves(slot, owner, movement, sink, readable);
  let timer = 0;
  let deadline = 0;

  const settle = (): void => {
    if (arrival.waiting() && movement.moved()) arrival.end("cancelled");
    if (movement.driven() && progressAt(slot) === READING_PROGRESS_MAX) sink.reached();
    window.clearTimeout(timer);
    timer = window.setTimeout(saves.keep, SAVE_DELAY_MS);
  };

  const restore = (): void => {
    if (signal.aborted) return;
    window.clearTimeout(deadline);
    saves.restore();
  };

  const readIfFits = (): void => {
    if (!signal.aborted) saves.readIfFits();
  };

  slot.addEventListener("scroll", settle, { passive: true, signal });
  window.addEventListener("pagehide", saves.leave, { signal });

  afterArrival(arrival, saves.placed, () => {
    if (signal.aborted) return;
    deadline = window.setTimeout(restore, READ_DEADLINE_MS);
    void document.fonts.ready.then(restore);
  });

  void document.fonts.ready.then(readIfFits);

  return () => {
    window.clearTimeout(deadline);
    window.clearTimeout(timer);
    saves.keep();
    visit.abort();
  };
}

function progressSink(
  itemId: number,
  revision: number,
  measured: Readonly<{ current: Readonly<Measuring> }>,
): ProgressSink {
  let reachedAt: string | null = null;
  let owed = false;

  const via =
    (act: "keep" | "flush"): Measured =>
    (percent) => {
      const { progress, database, itemRevision } = measured.current;
      const request = { percent, database, revision, itemRevision };
      const finished = reachedAt === database;

      progress[act](itemId, finished ? { ...request, readToEnd: true } : request);
      if (finished) owed = false;
    };

  return {
    keep: via("keep"),
    flush: via("flush"),
    pending: () => measured.current.progress.pending(itemId),
    reached: () => {
      reachedAt = measured.current.database;
      owed = true;
    },
    owes: () => owed,
  };
}

function holdsText({
  postText,
  repository,
  comments,
}: Readonly<Pick<ItemDetail, "postText" | "repository" | "comments">>): boolean {
  return postText !== null || repository !== null || comments.received > 0;
}

interface Measuring {
  readonly progress: ProgressSender;
  readonly database: string;
  readonly itemRevision: number;
}

export function useReadingPlace(
  slot: RefObject<HTMLElement | null>,
  { id: itemId, revision: listed }: Readonly<Pick<Item, "id" | "revision">>,
  shown: Readonly<DetailState>,
  progress: ProgressSender,
): void {
  const arrival = useArrival();
  const database = useLoadedDatabase();
  const revision = shown.status === "ready" ? shown.detail.highlights.revisions.post : null;
  const readable = shown.status === "ready" && holdsText(shown.detail);
  const itemRevision = shown.status === "ready" ? Math.max(listed, shown.detail.revision) : listed;
  const measured = useLatest<Measuring>({ progress, database, itemRevision });
  const sink = useMemo(
    () => (revision === null ? null : progressSink(itemId, revision, measured)),
    [itemId, revision, measured],
  );

  useLayoutEffect(() => {
    const element = slot.current;

    return sink !== null && element !== null
      ? watchVisit(element, { database, itemId }, arrival, sink, readable)
      : undefined;
  }, [slot, database, itemId, readable, arrival, sink]);
}
