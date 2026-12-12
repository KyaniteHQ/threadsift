import type { Item } from "../../src/core/contract/item-wire.ts";
import { READING_PROGRESS_MAX } from "../../src/core/contract/reading-progress.ts";
import type { ReadingProgressRequest } from "../../src/core/contract/reading-progress.ts";

type Request = Readonly<ReadingProgressRequest>;

type How = Readonly<{ keepalive: boolean; signal: AbortSignal | undefined }>;

type Put = (id: number, request: Request, how: How) => Promise<Item | "stale">;

export interface ProgressSender {
  readonly keep: (id: number, request: Request) => void;
  readonly flush: (id: number, request: Request) => void;
  readonly pending: (id: number) => boolean;
}

export interface ProgressOutcome {
  readonly answered: (item: Readonly<Item>) => void;
  readonly reconcile: () => void;
}

interface Lane {
  writing: AbortController;
  inFlight: Request;
  latest: Request | null;
}

function completes({ percent, readToEnd }: Request): boolean {
  return percent === READING_PROGRESS_MAX || readToEnd === true;
}

function carrying(earlier: Request | null, next: Request): Request {
  if (earlier === null || !completes(earlier) || completes(next)) return next;

  return earlier.database === next.database && earlier.revision === next.revision
    ? { ...next, readToEnd: true }
    : next;
}

export const NO_PROGRESS_SENDER: ProgressSender = {
  keep: () => {},
  flush: () => {},
  pending: () => false,
};

async function delivered(
  put: Put,
  { answered, reconcile }: Readonly<ProgressOutcome>,
  id: number,
  request: Request,
  how: How,
): Promise<void> {
  try {
    const reply = await put(id, request, how);

    if (reply === "stale") reconcile();
    else answered(reply);
  } catch {
    if (how.signal?.aborted !== true) reconcile();
  }
}

export function createProgressSender(put: Put, outcome: Readonly<ProgressOutcome>): ProgressSender {
  const lanes = new Map<number, Lane>();

  const drain = async (id: number, request: Request): Promise<void> => {
    const signal = lanes.get(id)?.writing.signal;

    await delivered(put, outcome, id, request, { keepalive: false, signal });

    const lane = lanes.get(id);
    const next = lane?.latest ?? null;

    if (lane === undefined || next === null) {
      lanes.delete(id);
      return;
    }

    lane.latest = null;
    lane.inFlight = next;
    lane.writing = new AbortController();

    return drain(id, next);
  };

  return {
    keep: (id, request) => {
      const lane = lanes.get(id);

      if (lane === undefined) {
        lanes.set(id, { writing: new AbortController(), inFlight: request, latest: null });
        void drain(id, request);
      } else {
        lane.latest = carrying(lane.latest ?? lane.inFlight, request);
      }
    },
    flush: (id, request) => {
      const lane = lanes.get(id);

      lane?.writing.abort();

      const final = lane === undefined ? request : carrying(lane.latest ?? lane.inFlight, request);

      if (lane !== undefined) lane.latest = null;

      void delivered(put, outcome, id, final, { keepalive: true, signal: undefined });
    },
    pending: (id) => lanes.has(id),
  };
}
