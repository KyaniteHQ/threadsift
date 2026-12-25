import { useEffect, useState } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { Ticket } from "../base/use-ticket.ts";
import { readStatus } from "./item-reads.ts";
import type { ItemRead } from "./item-reads.ts";
import type { ItemWrites, Written } from "./item-writes.ts";

const POLL_MS = 1000;
const SLOW_POLL_MS = 5000;
const FAST_POLLS = 10;
const WAIT_POLL_MAX_MS = 60_000;
const MAX_CONCURRENT_READS = 4;
const FAILED = "failed" as const;

interface Pending {
  readonly reads: number;
  readonly wait: Item["wait"];
  readonly due: number;
}

function pauseAfter({ reads, wait }: Pick<Pending, "reads" | "wait">): number {
  const normal = reads < FAST_POLLS ? POLL_MS : SLOW_POLL_MS;

  return wait === null
    ? normal
    : Math.max(normal, Math.min(wait.retryAt - Date.now(), WAIT_POLL_MAX_MS));
}

interface Polled {
  readonly ticket: Ticket;
  readonly since: ItemWrites["since"];
  readonly onRead: (item: Readonly<Item>, written: Written) => void;
  readonly onGone: (id: number) => void;
}

class ItemPolling {
  private readonly pending = new Map<number, Pending>();
  private timer = 0;
  private running = 0;
  private callbacks: Polled;

  constructor(callbacks: Polled) {
    this.callbacks = callbacks;
  }

  private readonly schedule = (): void => {
    window.clearTimeout(this.timer);
    if (document.hidden || this.running >= MAX_CONCURRENT_READS) return;

    const now = Date.now();
    let next = Infinity;
    for (const [id, item] of this.pending) {
      if (item.due > now) {
        next = Math.min(next, item.due);
        continue;
      }

      const started = { ...item, due: Infinity };
      this.pending.set(id, started);
      this.running += 1;
      void this.read(id, started);
      if (this.running >= MAX_CONCURRENT_READS) return;
    }

    if (Number.isFinite(next)) this.timer = window.setTimeout(this.schedule, next - now);
  };

  private async read(id: number, started: Pending): Promise<void> {
    const mine = this.callbacks.ticket.current();
    const written = this.callbacks.since();
    const wanted = () => this.pending.get(id) === started && !document.hidden;
    const answer = await readStatus(id, wanted, mine).catch(() => FAILED);
    this.running -= 1;

    if (this.pending.get(id) === started) {
      this.complete(id, started, {
        answer: answer === null || !mine.aborted ? answer : FAILED,
        written,
      });
    }
    this.schedule();
  }

  private complete(
    id: number,
    started: Pending,
    { answer, written }: Readonly<{ answer: ItemRead | typeof FAILED | null; written: Written }>,
  ): void {
    this.pending.delete(id);
    if (answer === null) {
      this.pending.set(id, { ...started, due: Date.now() });
      return;
    }
    if (answer === "gone") {
      this.callbacks.onGone(id);
      return;
    }
    const item = {
      reads: started.reads + 1,
      wait: answer === FAILED ? started.wait : answer.wait,
    };
    this.pending.set(id, { ...item, due: Date.now() + pauseAfter(item) });
    if (answer !== FAILED) this.callbacks.onRead(answer, written);
  }

  update(ids: string, polled: Polled): void {
    this.callbacks = polled;
    const active = new Set(ids === "" ? [] : ids.split(",").map(Number));
    for (const id of this.pending.keys()) {
      if (!active.has(id)) this.pending.delete(id);
    }

    const due = Date.now() + POLL_MS;
    for (const id of active) {
      if (!this.pending.has(id)) this.pending.set(id, { reads: 0, wait: null, due });
    }
    this.schedule();
  }

  listen() {
    document.addEventListener("visibilitychange", this.schedule);
    return () => {
      this.pending.clear();
      window.clearTimeout(this.timer);
      document.removeEventListener("visibilitychange", this.schedule);
    };
  }
}

export function useItemPolling(
  ids: string,
  { onRead, onGone, ticket, since }: Readonly<Polled>,
): void {
  const [polling] = useState(() => new ItemPolling({ onRead, onGone, ticket, since }));

  useEffect(() => polling.listen(), [polling]);
  useEffect(() => {
    polling.update(ids, { onRead, onGone, ticket, since });
  }, [polling, ids, onRead, onGone, ticket, since]);
}
