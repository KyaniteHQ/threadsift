import { useCallback } from "react";

import { useTicket } from "../base/use-ticket.ts";
import { linksNotKept, runBatches, unsent } from "./batch-run.ts";
import type { Ending, Progress } from "./batch-run.ts";
import type { SetShown } from "./shown.ts";

interface ManyInputs {
  readonly setShown: SetShown;
  readonly numbered: () => number;
  readonly landed: () => void;
  readonly settled: (sent: ReadonlyArray<string>, notKept: ReadonlyArray<string>) => void;
}

export type SendMany = (links: ReadonlyArray<string>, from?: Progress) => Promise<void>;

export function useManyLinks({ setShown, numbered, landed, settled }: ManyInputs) {
  const ticket = useTicket();

  const send = useCallback<SendMany>(
    async (links, from = unsent(links)) => {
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

      const { ending, ...progress } = await runBatches(from, {
        report: (reached) => {
          show(reached, null);
          if (reached.sent.length > from.sent.length) landed();
        },
        signal,
      });

      show(progress, ending);
      landed();

      if (ending.kind === "finished") settled(links, linksNotKept(progress));
    },
    [settled, landed, numbered, setShown, ticket],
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
