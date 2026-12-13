import { useCallback, useEffect, useState } from "react";
import type { RefObject } from "react";

import type { RestoreStatus } from "../../src/core/contract/restore-contract.ts";
import { useLibraryDatabase } from "./database-context.ts";
import { cancelRestore, fetchRestoreStatus, resumeRestore } from "./restore-api.ts";
import { RESTORE_TEXT } from "./restore-text.ts";
import { uploadZip } from "./restore-upload.ts";
import type { Progress, StatusRead } from "./restore-upload.ts";
import { useLatest } from "./use-latest.ts";
import { usePolling } from "./use-polling.ts";
import { outcomeOf, runningAction, useActionFlow } from "./use-settings-action.ts";
import type { RunAction } from "./use-settings-action.ts";
import { useTicket } from "./use-ticket.ts";

const SUPERSEDED: StatusRead = { kind: "superseded" };

interface Observed {
  readonly view: RestoreStatus;
  readonly askedAt: number;
}

function useStatus() {
  const [observed, setObserved] = useState<Observed | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const ticket = useTicket();
  const view = observed?.view ?? null;

  const refresh = useCallback(async (): Promise<StatusRead> => {
    const signal = ticket.take();
    const askedAt = Date.now();

    try {
      const next = await fetchRestoreStatus(signal);

      if (signal.aborted) return SUPERSEDED;

      setObserved({ view: next, askedAt });
      setLoadFailed(false);

      return { kind: "read", view: next };
    } catch {
      if (signal.aborted) return SUPERSEDED;

      setLoadFailed(true);

      return { kind: "failed" };
    }
  }, [ticket]);

  useEffect(() => {
    const load = async (): Promise<void> => {
      await refresh();
    };

    void load();
  }, [refresh]);

  usePolling(view?.state === "running" || view?.state === "cancelling", refresh);

  return { observed, view, loadFailed: view === null && loadFailed, refresh };
}

function useRestoredLibrary(observed: Observed | null, followed: number | null) {
  const { name, adopt, recheck } = useLibraryDatabase();
  const view = observed?.view;
  const following = view !== undefined && view.state !== "none" && view.id === followed;
  const finished = following && view.state === "done" ? view.id : null;

  useEffect(() => {
    if (observed === null || observed.view.database === name) return;

    if (following) adopt(observed.view.database, observed.askedAt);
    else recheck();
  }, [observed, following, name, adopt, recheck]);

  useEffect(() => {
    if (finished !== null) recheck();
  }, [finished, recheck]);

  return name;
}

type Action = "choose" | "cancel" | "resume";

const FAILED = {
  choose: RESTORE_TEXT.failed,
  cancel: RESTORE_TEXT.cancelFailed,
  resume: RESTORE_TEXT.resumeFailed,
} as const satisfies Record<Action, string>;

function useEnding(
  latest: Readonly<RefObject<RestoreStatus | null>>,
  refresh: () => Promise<StatusRead>,
  run: RunAction<Action>,
  follow: (id: number) => void,
) {
  const end = useCallback(
    (action: "cancel" | "resume", request: (id: number) => Promise<void>) => {
      const current = latest.current;

      if (current === null || current.state === "none" || current.state === "done") return;

      const { id } = current;

      follow(id);
      void run(action, async () => {
        await request(id);
        const next = await refresh();

        return next.kind === "failed" ? { kind: "error", text: RESTORE_TEXT.loadFailed } : null;
      });
    },
    [latest, refresh, run, follow],
  );

  const cancel = useCallback(() => {
    end("cancel", cancelRestore);
  }, [end]);

  const resume = useCallback(() => {
    end("resume", resumeRestore);
  }, [end]);

  return { cancel, resume };
}

export type RestoreRead = () => Promise<StatusRead>;

export function useRestore() {
  const { observed, view, loadFailed, refresh } = useStatus();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [followed, follow] = useState<number | null>(null);
  const { flow, run } = useActionFlow<Action>(FAILED);
  const latest = useLatest(view);
  const { cancel, resume } = useEnding(latest, refresh, run, follow);
  const database = useRestoredLibrary(observed, followed);

  const choose = useCallback(
    (file: Readonly<File>) => {
      const upload = async () => {
        try {
          return await uploadZip(database, file, latest.current, {
            progress: setProgress,
            refresh,
            follow,
          });
        } finally {
          setProgress(null);
        }
      };

      void run("choose", upload);
    },
    [database, latest, refresh, run],
  );

  return {
    view,
    loadFailed,
    refresh,
    progress,
    acting: runningAction(flow),
    result: outcomeOf(flow),
    choose,
    cancel,
    resume,
  };
}
