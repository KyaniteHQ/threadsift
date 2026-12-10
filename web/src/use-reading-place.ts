import { useLayoutEffect, useMemo } from "react";
import type { RefObject } from "react";

import type { ReadingProgress } from "../../src/core/contract/reading-progress.ts";
import { READ_DEADLINE_MS } from "./calls.ts";
import { useDatabase } from "./database-context.ts";
import { useArrivals } from "./place-arrival.ts";
import type { ProgressSender } from "./progress-sender.ts";
import {
  anchorAt,
  keepPlace,
  placeOf,
  progressAt,
  scrollToAnchor,
  watchNavigation,
} from "./reading-place.ts";
import type { PlaceOwner } from "./reading-place.ts";
import type { DetailState } from "./use-item-detail.ts";
import { useLatest } from "./use-latest.ts";

const SAVE_DELAY_MS = 400;

type Measured = (percent: ReadingProgress | null) => void;

interface ProgressSink {
  readonly keep: Measured;
  readonly flush: Measured;
  readonly pending: () => boolean;
}

interface Movement {
  readonly moved: () => boolean;
  readonly placed: () => void;
}

const SCROLL_KEYS: ReadonlySet<string> = new Set([
  " ",
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

function watchOwnerScroll(slot: HTMLElement, signal: AbortSignal): Movement {
  let armed = false;
  let moved = false;
  let seenAt = slot.scrollTop;
  const arm = (): void => {
    armed = true;
  };
  const scrolledByOwner = (): boolean => armed && slot.scrollTop !== seenAt;

  slot.addEventListener("wheel", arm, { passive: true, signal });
  slot.addEventListener("touchmove", arm, { passive: true, signal });
  slot.addEventListener(
    "keydown",
    (event) => {
      if (SCROLL_KEYS.has(event.key)) arm();
    },
    { signal },
  );
  slot.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target === slot) arm();
    },
    { signal },
  );
  slot.addEventListener(
    "scroll",
    () => {
      moved ||= scrolledByOwner();
      seenAt = slot.scrollTop;
    },
    { passive: true, signal },
  );
  watchNavigation(slot, signal, () => {
    moved = true;
  });

  return {
    moved: () => moved || scrolledByOwner(),
    placed: () => {
      armed = false;
      seenAt = slot.scrollTop;
    },
  };
}

function restorePlace(slot: HTMLElement, owner: PlaceOwner): void {
  const anchor = placeOf(owner);

  if (anchor !== null) scrollToAnchor(slot, anchor);
}

interface VisitSaves {
  readonly keep: () => void;
  readonly leave: () => void;
  readonly restore: () => void;
}

function visitSaves(
  slot: HTMLElement,
  owner: PlaceOwner,
  movement: Movement,
  sink: ProgressSink,
  arriving: boolean,
): VisitSaves {
  let restored = arriving;
  let sent: ReadingProgress | null | undefined;

  const save = (send: Measured, repeat: boolean): void => {
    const moved = movement.moved();

    if (restored || moved) keepPlace(owner, anchorAt(slot));

    const percent = progressAt(slot);

    if (moved && (repeat || percent !== sent)) {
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

      restored = true;
    },
  };
}

function watchVisit(
  slot: HTMLElement,
  owner: PlaceOwner,
  arriving: boolean,
  sink: ProgressSink,
): () => void {
  slot.scrollTop = 0;

  const visit = new AbortController();
  const { signal } = visit;
  const saves = visitSaves(slot, owner, watchOwnerScroll(slot, signal), sink, arriving);
  let timer = 0;
  let deadline = 0;

  const settle = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(saves.keep, SAVE_DELAY_MS);
  };

  const restore = (): void => {
    if (signal.aborted) return;

    window.clearTimeout(deadline);
    saves.restore();
  };

  slot.addEventListener("scroll", settle, { passive: true, signal });
  window.addEventListener("pagehide", saves.leave, { signal });

  if (!arriving) {
    deadline = window.setTimeout(restore, READ_DEADLINE_MS);
    void document.fonts.ready.then(restore);
  }

  return () => {
    window.clearTimeout(deadline);
    window.clearTimeout(timer);
    saves.keep();
    visit.abort();
  };
}

function progressSink(
  itemId: number,
  measured: Readonly<{ current: Readonly<Measuring> }>,
): ProgressSink {
  const via =
    (act: "keep" | "flush"): Measured =>
    (percent) => {
      const { progress, database, revision } = measured.current;

      if (revision !== null) progress[act](itemId, { percent, database, revision });
    };

  return {
    keep: via("keep"),
    flush: via("flush"),
    pending: () => measured.current.progress.pending(itemId),
  };
}

interface Measuring {
  readonly progress: ProgressSender;
  readonly database: string;
  readonly revision: number | null;
}

export function useReadingPlace(
  slot: RefObject<HTMLElement | null>,
  itemId: number,
  shown: Readonly<DetailState>,
  progress: ProgressSender,
): void {
  const { pending } = useArrivals();
  const database = useDatabase();
  const ready = shown.status === "ready";
  const revision = shown.status === "ready" ? shown.detail.highlights.revisions.post : null;
  const measured = useLatest<Measuring>({ progress, database, revision });
  const sink = useMemo(() => progressSink(itemId, measured), [itemId, measured]);

  useLayoutEffect(() => {
    const element = slot.current;

    return ready && element !== null
      ? watchVisit(element, { database, itemId }, pending(), sink)
      : undefined;
  }, [slot, database, itemId, ready, pending, sink]);
}
