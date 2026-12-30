import { useCallback } from "react";

import { importNameOf } from "../../../src/core/contract/import-list.ts";
import { useTicket } from "../base/use-ticket.ts";
import { NO_COUNTS } from "./batch-api.ts";
import { runBatches } from "./batch-run.ts";
import type { Ending, Progress } from "./batch-run.ts";
import type { SetShown } from "./shown.ts";

const NOTHING_SENT: Progress = { done: 0, counts: NO_COUNTS, uncounted: 0 };

interface ManyInputs {
  readonly setShown: SetShown;
  readonly numbered: () => number;
  readonly landed: () => void;
  readonly cleared: (links: ReadonlyArray<string>) => void;
}

export type SendMany = (links: ReadonlyArray<string>, from?: Progress) => Promise<void>;

export function useManyLinks({ setShown, numbered, landed, cleared }: ManyInputs) {
  const ticket = useTicket();

  const send = useCallback<SendMany>(
    async (links, from = NOTHING_SENT) => {
      const signal = ticket.take();
      const seq = numbered();
      const show = (progress: Progress, ending: Ending | null): void => {
        setShown({
          kind: "many",
          links,
          progress,
          ending,
          seq,
        });
      };

      show(from, null);

      const { ending, ...progress } = await runBatches(links, await importNameOf(links), from, {
        report: (reached) => {
          show(reached, null);
          if (reached.done > from.done) landed();
        },
        signal,
      });

      show(progress, ending);
      landed();

      if (ending.kind === "finished") cleared(links);
    },
    [cleared, landed, numbered, setShown, ticket],
  );

  const stop = useCallback(() => {
    ticket.take();
    setShown((current) =>
      current?.kind === "many" && current.ending === null
        ? { ...current, ending: "stopping" }
        : current,
    );
  }, [setShown, ticket]);

  return { send, stop };
}
