import { useCallback, useState } from "react";

import { useTicket } from "../base/use-ticket.ts";
import { NO_COUNTS } from "./import-api.ts";
import { plannedOf, runImport } from "./import-run.ts";
import type { Outcome, Position, Progress } from "./import-run.ts";
import type { Check } from "./use-import-list.ts";

type RunningState = {
  readonly phase: "running";
  readonly name: string;
  readonly progress: Progress;
  readonly stopping: boolean;
  readonly waiting: boolean;
};

export type RunState =
  | { readonly phase: "idle" }
  | RunningState
  | { readonly phase: "ended"; readonly name: string; readonly outcome: Outcome };

export const NOT_STARTED = { counts: NO_COUNTS, uncounted: 0 } as const satisfies Omit<
  Progress,
  "done"
>;

const IDLE: RunState = { phase: "idle" };

export function shownRun(state: RunState, check: Check): RunState {
  if (state.phase === "running") return state;

  return state.phase === "ended" && check.status === "ready" && state.name === check.name
    ? state
    : IDLE;
}

function started(name: string, progress: Progress): RunningState {
  return { phase: "running", name, progress, stopping: false, waiting: false };
}

function whileRunning(change: (running: RunningState) => RunningState) {
  return (now: RunState): RunState => (now.phase === "running" ? change(now) : now);
}

export function useImportRun(seal: () => void) {
  const [state, setState] = useState<RunState>(IDLE);
  const ticket = useTicket();

  const start = useCallback(
    (links: ReadonlyArray<string>, name: string, from: Position) => {
      const signal = ticket.take();

      const run = async (): Promise<void> => {
        const outcome = await runImport(links, name, from, {
          report: (progress) => {
            setState(whileRunning((now) => ({ ...now, progress })));
          },
          waiting: (waiting) => {
            setState(whileRunning((now) => ({ ...now, waiting })));
          },
          signal,
        });

        setState({ phase: "ended", name, outcome });
      };

      seal();
      setState(started(name, plannedOf(from)));
      void run();
    },
    [seal, ticket],
  );

  const stop = useCallback(() => {
    ticket.take();
    setState(whileRunning((now) => ({ ...now, stopping: true })));
  }, [ticket]);

  return { state, start, stop };
}

export type ImportRun = Readonly<ReturnType<typeof useImportRun>>;
