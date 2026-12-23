import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import type { Item } from "../src/core/contract/item-wire.ts";
import { DatabaseContext } from "../web/src/database-context.ts";
import { useNewLibraryStore } from "../web/src/library-store.ts";
import { ArrivalContext } from "../web/src/place-arrival.ts";
import type { Arrival } from "../web/src/place-arrival.ts";
import { useProgressSender } from "../web/src/use-progress-sender.ts";
import { useReadingPlace } from "../web/src/use-reading-place.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { DATABASE, drawn, openOn } from "./react-page.ts";
import { storedItem, storedReading } from "./reading-fixtures.ts";

const { createElement, useLayoutEffect, useMemo, useRef, useState } = await import("react");

type Detail = Awaited<ReturnType<Instance["detail"]>>;

const NO_ARRIVAL: Arrival = {
  place: null,
  waiting: () => false,
  end: () => {},
  whenEnded: () => {},
};

const WINDOW_PX = 100;

const LONGEST_PAUSE_MS = 1000;

interface Drawn {
  readonly slot: HTMLElement;
  readonly mark: (read: boolean) => void;
}

interface Shown {
  readonly start: Item;
  readonly detail: Detail;
  readonly heightPx: number;
  readonly draws: (reader: Drawn) => void;
}

function Reader({ start, detail, heightPx, draws }: Shown) {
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
      scrollHeight: { configurable: true, value: heightPx },
      scrollTop: { configurable: true, writable: true, value: 0 },
    });
  }, [heightPx]);

  useReadingPlace(
    slot,
    item,
    { status: "ready", detail, copy: "current", answered: detail },
    progress,
  );

  useLayoutEffect(() => {
    assert.ok(slot.current);
    draws({
      slot: slot.current,
      mark: (read) => {
        store.marks.press({ id: item.id, revision: item.revision, title: "A page" }, read);
      },
    });
  });

  return createElement("div", { ref: slot });
}

function pagePauses() {
  const waiting = new Map<number, () => void>();
  let last = 0;

  Object.assign(window, {
    setTimeout: (run: () => void, ms: number) => {
      last += 1;
      if (ms < LONGEST_PAUSE_MS) waiting.set(last, run);

      return last;
    },
    clearTimeout: (timer: number) => {
      waiting.delete(timer);
    },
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
  private gate: Promise<void> | null = null;
  private refuses = false;

  constructor(t: TestContext, instance: Instance) {
    t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) => {
      const answer = this.answer(path, () => instance.request(path, init));

      this.answers.add(answer);

      return answer;
    });
  }

  private async answer(path: string, send: () => Promise<Response>): Promise<Response> {
    if (!path.endsWith("/reading-progress")) return send();

    const { gate, refuses } = this;

    this.gate = null;
    this.refuses = false;
    await gate;

    return refuses ? new Response(null, { status: 503 }) : send();
  }

  holdNext(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();

    this.gate = promise;

    return resolve;
  }

  refuseNext(): void {
    this.refuses = true;
  }

  async quiet(): Promise<void> {
    const { size } = this.answers;

    await Promise.allSettled(this.answers);
    await drawn();
    if (this.answers.size > size) await this.quiet();
  }
}

export async function openReader(
  page: Readonly<Element>,
  instance: Instance,
  { heightPx = 10 * WINDOW_PX, read = false }: Readonly<{ heightPx?: number; read?: boolean }> = {},
) {
  const { db } = instance.core;
  const id = await storedItem(db, { readToEnd: read });
  const detail = await instance.detail(id);
  const pause = pagePauses();
  let reader: Drawn | null = null;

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
          heightPx,
          draws: (next: Drawn) => {
            reader = next;
          },
        }),
      ),
    ),
  );

  const here = (): Drawn => reader ?? assert.fail("no Reader was drawn");

  return {
    id,
    close,
    pause,
    mark: (to: boolean) => {
      here().mark(to);
    },
    scrollTo: (percent: number) => {
      const { slot } = here();

      slot.dispatchEvent(new window.Event("wheel"));
      slot.scrollTop = (percent / 100) * (heightPx - WINDOW_PX);
      slot.dispatchEvent(new window.Event("scroll"));
    },
    markStored: () =>
      until(
        "the mark is stored",
        () => storedReading(db, id),
        ({ revision }) => revision > detail.revision,
      ),
    stored: async () => {
      const { percent, read: readToEnd } = await storedReading(db, id);

      return { percent, read: readToEnd };
    },
  };
}
