import type { RestoreStatus } from "../../src/core/contract/restore-contract.ts";
import { POLL_MS } from "./poll-interval.ts";
import type { StatusRead } from "./restore-upload.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "./write-deadlines.ts";

export type IssuedFrom = Exclude<RestoreStatus["state"], "none">;

export interface Issued {
  readonly id: number;
  readonly from: IssuedFrom;
}

type Phase = "reading" | "final-reading" | "ended";

export interface Recovery {
  readonly start: () => Promise<void>;
  readonly stop: () => void;
}

const FAILED: StatusRead = { kind: "failed" };

function stillIssued({ id, from }: Readonly<Issued>, view: RestoreStatus): boolean {
  return view.state !== "none" && view.state === from && view.id === id;
}

function settled(read: () => Promise<StatusRead>): Promise<StatusRead> {
  return read().catch(() => FAILED);
}

function after(stopped: AbortSignal, ms: number, step: () => void): void {
  const timer = window.setTimeout(step, ms);

  stopped.addEventListener(
    "abort",
    () => {
      window.clearTimeout(timer);
    },
    { once: true },
  );
}

function whenShown(stopped: AbortSignal, step: () => void): void {
  if (!document.hidden) {
    step();

    return;
  }

  const waiting = new AbortController();

  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) return;

      waiting.abort();
      step();
    },
    { signal: AbortSignal.any([stopped, waiting.signal]) },
  );
}

function nextPoll(stopped: AbortSignal, step: () => void): void {
  after(stopped, POLL_MS, () => {
    whenShown(stopped, step);
  });
}

export function lostAnswerRecovery(
  issued: Readonly<Issued>,
  read: () => Promise<StatusRead>,
  ended: () => void,
): Recovery {
  let phase: Phase = "reading";
  const stopping = new AbortController();

  const end = (): void => {
    if (phase === "ended") return;

    phase = "ended";
    stopping.abort();
    ended();
  };

  const reading = async (): Promise<void> => {
    const outcome = await settled(read);

    if (phase !== "reading") return;

    if (outcome.kind === "read" && !stillIssued(issued, outcome.view)) {
      end();
      return;
    }

    nextPoll(stopping.signal, () => {
      if (phase === "reading") void reading();
    });
  };

  const finalReading = (): void => {
    if (phase !== "reading") return;

    phase = "final-reading";
    whenShown(stopping.signal, () => {
      void settled(read).then(end);
    });
  };

  return {
    start: () => {
      after(stopping.signal, DATABASE_WRITE_DEADLINE_MS, finalReading);

      return reading();
    },
    stop: end,
  };
}
