import { useCallback, useEffect, useState } from "react";
import type { RefObject } from "react";

import type { RestoreStatus } from "../../src/core/contract/restore-contract.ts";
import { useLibraryDatabase } from "./database-context.ts";
import { observedLater } from "./database-storage.ts";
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
}

interface Reconciling {
  readonly id: number;
  readonly after: Observed | null;
}

type Verdict = "accepted" | "dropped" | "read-again";

type Accept = (view: RestoreStatus, startedAt: number, arrivedAt: number) => Promise<Verdict>;

function useReconciling(observed: Observed | null) {
  const [reconciling, settle] = useState<Reconciling | null>(null);
  const seen = useLatest(observed);
  const reconcile = useCallback(
    (id: number) => {
      settle({ id, after: seen.current });
    },
    [seen],
  );

  return { reconciling, reconcile, settle };
}

function useStatusReads(refresh: () => Promise<StatusRead>, polling: boolean) {
  useEffect(() => {
    const load = async (): Promise<void> => {
      await refresh();
    };

    void load();
  }, [refresh]);

  usePolling(polling, refresh);
}

function useStatus(accept: Accept) {
  const [observed, setObserved] = useState<Observed | null>(null);
  const reconciliation = useReconciling(observed);
  const { reconcile } = reconciliation;
  const [loadFailed, setLoadFailed] = useState(false);
  const ticket = useTicket();
  const accepting = useLatest(accept);
  const view = observed?.view ?? null;

  const refresh = useCallback(async (): Promise<StatusRead> => {
    const signal = ticket.take();
    const startedAt = Date.now();

    try {
      const next = await fetchRestoreStatus(signal);
      const verdict = signal.aborted
        ? "dropped"
        : await accepting.current(next, startedAt, Date.now());

      if (verdict === "read-again" && next.state !== "none") reconcile(next.id);

      if (verdict !== "accepted" || signal.aborted) return SUPERSEDED;

      setObserved({ view: next });
      setLoadFailed(false);

      return { kind: "read", view: next };
    } catch {
      if (signal.aborted) return SUPERSEDED;

      setLoadFailed(true);

      return { kind: "failed" };
    }
  }, [ticket, accepting, reconcile]);

  useStatusReads(
    refresh,
    view?.state === "running" ||
      view?.state === "cancelling" ||
      reconciliation.reconciling !== null,
  );

  return { observed, view, loadFailed: view === null && loadFailed, refresh, ...reconciliation };
}

function useAccept(followed: number | null): Accept {
  const { name, adopt, recheck } = useLibraryDatabase();

  return useCallback(
    async (view, startedAt, arrivedAt) => {
      if (view.database === name) return "accepted";

      const observed = { database: view.database, startedAt, arrivedAt };

      if (view.state === "none" || view.id !== followed) {
        recheck();

        return observedLater(observed) ? "accepted" : "dropped";
      }

      return (await adopt(observed)) ? "accepted" : "read-again";
    },
    [name, followed, adopt, recheck],
  );
}

function useRestoredLibrary(observed: Observed | null, followed: number | null) {
  const { name, recheck } = useLibraryDatabase();
  const view = observed?.view;
  const finished =
    view !== undefined && view.state === "done" && view.id === followed ? view.id : null;

  useEffect(() => {
    if (finished !== null) recheck();
  }, [finished, recheck]);

  return name;
}

function useReconciled(
  observed: Observed | null,
  reconciling: Reconciling | null,
  name: string,
  settle: (reconciling: null) => void,
) {
  useEffect(() => {
    if (observed === null || reconciling === null || observed === reconciling.after) return;

    const { view } = observed;

    if (view.state === "none" || view.id !== reconciling.id || view.database === name) settle(null);
  }, [observed, reconciling, name, settle]);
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
  reconcile: (id: number) => void,
) {
  const end = useCallback(
    (action: "cancel" | "resume", request: (id: number) => Promise<void>) => {
      const current = latest.current;

      if (current === null || current.state === "none" || current.state === "done") return;

      const { id } = current;

      follow(id);
      void run(action, async () => {
        await request(id);
        reconcile(id);
        const next = await refresh();

        return next.kind === "failed" ? { kind: "error", text: RESTORE_TEXT.loadFailed } : null;
      });
    },
    [latest, refresh, run, follow, reconcile],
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
  const [followed, follow] = useState<number | null>(null);
  const accept = useAccept(followed);
  const { observed, view, loadFailed, refresh, reconciling, reconcile, settle } = useStatus(accept);
  const [progress, setProgress] = useState<Progress | null>(null);
  const { flow, run } = useActionFlow<Action>(FAILED);
  const latest = useLatest(view);
  const { cancel, resume } = useEnding(latest, refresh, run, follow, reconcile);
  const database = useRestoredLibrary(observed, followed);

  useReconciled(observed, reconciling, database, settle);

  const choose = useCallback(
    (file: Readonly<File>) => {
      const upload = async () => {
        try {
          return await uploadZip(database, file, latest.current, {
            progress: setProgress,
            refresh,
            follow,
            reconcile,
          });
        } finally {
          setProgress(null);
        }
      };

      void run("choose", upload);
    },
    [database, latest, refresh, run, reconcile],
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
