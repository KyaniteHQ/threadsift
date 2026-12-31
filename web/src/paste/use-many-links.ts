import { useCallback, useEffect, useRef } from "react";

import { useTicket } from "../base/use-ticket.ts";
import { useLibraryDatabase } from "../data/database-context.ts";
import { linksNotKept, runBatches, unsent } from "./batch-run.ts";
import type { Ending, Progress } from "./batch-run.ts";
import { forgetRun, keepRun, newRunKey, whenLeft, whileItRuns } from "./link-runs.ts";
import type { LinkRun } from "./link-runs.ts";
import type { SetShown } from "./shown.ts";

interface ManyInputs {
  readonly setShown: SetShown;
  readonly numbered: () => number;
  readonly landed: () => void;
  readonly settled: (sent: ReadonlyArray<string>, notKept: ReadonlyArray<string>) => void;
}

export type SendMany = (links: ReadonlyArray<string>, from?: Progress) => Promise<void>;

function holdsRest(links: ReadonlyArray<string>, { progress }: LinkRun): boolean {
  const all = new Set(links);

  return progress.left.every((link) => all.has(link));
}

export function useManyLinks({ setShown, numbered, landed, settled }: ManyInputs) {
  const { name: database } = useLibraryDatabase();
  const ticket = useTicket();
  const last = useRef<LinkRun | null>(null);

  useEffect(() => {
    let here = true;

    whenLeft(database, (run) => {
      if (!here || last.current !== null) return;

      last.current = run;

      const { links, progress } = run;
      const seq = numbered();

      setShown(
        (shown) => shown ?? { kind: "many", links, progress, ending: { kind: "left" }, seq },
      );
    });

    return () => {
      here = false;
    };
  }, [database, numbered, setShown]);

  const forget = useCallback(() => {
    if (last.current !== null) forgetRun(last.current);

    last.current = null;
  }, []);

  const send = useCallback<SendMany>(
    async (links, from) => {
      const signal = ticket.take();
      const seq = numbered();
      const start = from ?? unsent(links);

      if (from === undefined && last.current !== null) {
        if (holdsRest(links, last.current)) forget();
        else last.current = null;
      }

      const key = last.current?.key ?? newRunKey(database);

      const show = (progress: Progress, ending: Ending | null): void => {
        const run = { key, links, progress };

        last.current = run;
        if (ending?.kind === "finished") forget();
        else keepRun(database, run);

        setShown({
          kind: "many",
          links,
          progress,
          ending,
          seq,
        });
      };

      show(start, null);

      await whileItRuns(key, async () => {
        const { ending, ...progress } = await runBatches(start, {
          report: (reached) => {
            show(reached, null);
            if (reached.sent.length > start.sent.length) landed();
          },
          signal,
        });

        show(progress, ending);
        landed();

        if (ending.kind === "finished") settled(links, linksNotKept(progress));
      });
    },
    [database, forget, settled, landed, numbered, setShown, ticket],
  );

  const stop = useCallback(() => {
    ticket.take();
    setShown((current) =>
      current?.kind === "many" && current.ending === null
        ? { ...current, ending: "stopping" }
        : current,
    );
  }, [setShown, ticket]);

  return { send, stop, forget };
}
