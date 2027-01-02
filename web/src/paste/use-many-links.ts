import { useCallback, useEffect } from "react";

import { useTicket } from "../base/use-ticket.ts";
import { useLibraryDatabase } from "../data/database-context.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { linksNotKept, runBatches } from "./batch-run.ts";
import type { Ending, Progress } from "./batch-run.ts";
import { forgetRun, keepRun, newRun, whenLeft, whileItRuns } from "./link-runs.ts";
import type { LinkRun } from "./link-runs.ts";
import type { SetShown } from "./shown.ts";
import { forgetUnsaved } from "./unsaved-link.ts";

interface ManyInputs {
  readonly setShown: SetShown;
  readonly numbered: () => number;
  readonly landed: () => void;
  readonly settled: (sent: ReadonlyArray<string>, notKept: ReadonlyArray<string>) => void;
}

export type SendMany = (links: ReadonlyArray<string>, from?: LinkRun) => Promise<void>;

export function useManyLinks({ setShown, numbered, landed, settled }: ManyInputs) {
  const { name: database } = useLibraryDatabase();
  const { waitingRemovals } = useLibraryStore();
  const ticket = useTicket();

  useEffect(() => {
    let here = true;

    whenLeft(database, (run) => {
      if (!here) return;

      const seq = numbered();

      setShown((shown) => shown ?? { kind: "many", ...run, ending: { kind: "left" }, seq });
    });

    return () => {
      here = false;
    };
  }, [database, numbered, setShown]);

  const send = useCallback<SendMany>(
    async (links, from) => {
      waitingRemovals.keepSaved(links);
      for (const link of links) forgetUnsaved(link);

      const signal = ticket.take();
      const seq = numbered();
      const run = from ?? newRun(database, links);

      const show = (progress: Progress, ending: Ending | null): void => {
        setShown({ kind: "many", key: run.key, links, progress, ending, seq });
      };

      show(run.progress, null);

      await whileItRuns(run, async (start) => {
        const { ending, ...progress } = await runBatches(start, {
          report: (reached) => {
            keepRun(database, { ...run, progress: reached });
            show(reached, null);
            if (reached.sent.length > start.sent.length) landed();
          },
          signal,
        });

        if (ending.kind === "finished") forgetRun(run.key);
        else keepRun(database, { ...run, progress });

        show(progress, ending);
        landed();

        if (ending.kind === "finished") settled(links, linksNotKept(progress));
      });
    },
    [database, settled, landed, numbered, setShown, ticket, waitingRemovals],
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
