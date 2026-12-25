import assert from "node:assert/strict";

import type { TestContext } from "vitest";

import type { Item } from "../src/core/contract/item-wire.ts";
import { DatabaseContext } from "../web/src/data/database-context.ts";
import { ArrivalContext, NO_ARRIVAL } from "../web/src/reader/place-arrival.ts";
import { useReadingPlace } from "../web/src/reader/use-reading-place.ts";
import { useNewLibraryStore } from "../web/src/store/library-store.ts";
import { useProgressSender } from "../web/src/store/use-progress-sender.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import type { Instance } from "./instance.ts";
import { DATABASE, drawn, giveWindow, openOn } from "./react-page.ts";
import { storedItem, storedReading } from "./reading-fixtures.ts";

const { createElement, useLayoutEffect, useMemo, useRef, useState } = await import("react");

type Detail = Awaited<ReturnType<Instance["detail"]>>;

const WINDOW_PX = 100;

const PAGE_PX = 10 * WINDOW_PX;

const LONGEST_PAUSE_MS = 1000;

interface Shown {
  readonly start: Item;
  readonly detail: Detail;
  readonly draws: (slot: HTMLElement) => void;
}

function Reader({ start, detail, draws }: Shown) {
  const [item, setItem] = useState(start);
  const slot = useRef<HTMLDivElement>(null);
  const store = useNewLibraryStore();

  const library = useMemo(
    () => ({
      take: (copy: Item) => {
        setItem((held) => (copy.revision < held.revision ? held : copy));
      },
      confirm: () => Promise.resolve(true),
      reload: () => {},
    }),
    [],
  );

  const progress = useProgressSender(store.writes, library, library.reload);

  useLayoutEffect(() => store.draws(library), [library, store]);

  useLayoutEffect(() => {
    const element = slot.current;

    assert.ok(element);
    Object.defineProperties(element, {
      clientHeight: { configurable: true, value: WINDOW_PX },
      scrollHeight: { configurable: true, value: PAGE_PX },
      scrollTop: { configurable: true, writable: true, value: 0 },
    });
  }, []);

  useReadingPlace(
    slot,
    item,
    { status: "ready", detail, copy: "current", answered: detail },
    progress,
  );

  useLayoutEffect(() => {
    assert.ok(slot.current);
    draws(slot.current);
  });

  return createElement("div", { ref: slot });
}

function pagePauses() {
  const waiting = new Map<number, () => void>();
  let last = 0;

  giveWindow("setTimeout", (run: () => void, ms: number) => {
    last += 1;
    if (ms < LONGEST_PAUSE_MS) waiting.set(last, run);

    return last;
  });
  giveWindow("clearTimeout", (timer: number) => {
    waiting.delete(timer);
  });

  return (): void => {
    for (const [timer, run] of waiting) {
      waiting.delete(timer);
      run();
    }
  };
}

export class ReadingNetwork {
  private readonly answers = new Set<Promise<unknown>>();

  constructor(t: TestContext, instance: Instance) {
    fetchStandIn((path, init) => {
      const answer = instance.request(path, init);

      this.answers.add(answer);

      return answer;
    });
  }

  async quiet(): Promise<void> {
    const { size } = this.answers;

    await Promise.allSettled(this.answers);
    await drawn();
    if (this.answers.size > size) await this.quiet();
  }
}

export async function openReader(page: Readonly<Element>, instance: Instance) {
  const { db } = instance.core;
  const id = await storedItem(db, { readToEnd: false });
  const detail = await instance.detail(id);
  const pause = pagePauses();
  let slot: HTMLElement | null = null;

  const { close } = await openOn(
    page,
    createElement(
      DatabaseContext,
      { value: { ...DATABASE, name: instance.database.libraryName() } },
      createElement(
        ArrivalContext,
        { value: NO_ARRIVAL },
        createElement(Reader, {
          start: await instance.settledItem(id),
          detail,
          draws: (next: HTMLElement) => {
            slot = next;
          },
        }),
      ),
    ),
  );

  const here = (): HTMLElement => slot ?? assert.fail("no Reader was drawn");

  return {
    id,
    close,
    pause,
    scrollTo: (percent: number) => {
      const element = here();

      element.dispatchEvent(new window.Event("wheel"));
      element.scrollTop = (percent / 100) * (PAGE_PX - WINDOW_PX);
      element.dispatchEvent(new window.Event("scroll"));
    },
    stored: async () => {
      const { percent, read } = await storedReading(db, id);

      return { percent, read };
    },
  };
}
