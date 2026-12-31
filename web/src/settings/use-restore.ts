import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { RefObject } from "react";

import type { RestoreStatus } from "../../../src/core/contract/restore-contract.ts";
import { useReadAgain } from "../base/seen-again.ts";
import { useLatest } from "../base/use-latest.ts";
import { usePolling } from "../base/use-polling.ts";
import { useTicket } from "../base/use-ticket.ts";
import { useLibraryDatabase } from "../data/database-context.ts";
import type { Publish } from "../data/database-context.ts";
import { whenLater } from "../data/entered-library.ts";
import { outcomeOf, runningAction, useActionFlow } from "../kit/use-settings-action.ts";
import type { Outcome, RunAction } from "../kit/use-settings-action.ts";
import { cancelRestore, fetchRestoreStatus, resumeRestore } from "./restore-api.ts";
import { RESTORE_TEXT } from "./restore-text.ts";
import { uploadKnown, uploadZip } from "./restore-upload.ts";
import type { RestoreRead, StatusRead } from "./restore-upload.ts";
import { keepUpload, runningUpload, watchUpload } from "./running-upload.ts";

const SUPERSEDED: StatusRead = { kind: "superseded" };

interface Observed {
  readonly view: RestoreStatus;
}

interface Reconciling {
  readonly id: number | null;
  readonly after: Observed | null;
}

type Accept = (
  view: RestoreStatus,
  startedAt: number,
  arrivedAt: number,
  publish: Publish,
) => Promise<boolean>;

function useReconciling(observed: Observed | null) {
  const [reconciling, settle] = useState<Reconciling | null>(null);
  const seen = useLatest(observed);
  const reconcile = useCallback(
    (id: number | null) => {
      settle({ id, after: seen.current });
    },
    [seen],
  );

  return { reconciling, reconcile, settle };
}

function useLifetime(): Readonly<RefObject<AbortController | null>> {
  const life = useRef<AbortController | null>(null);

  useEffect(() => {
    const alive = new AbortController();

    life.current = alive;

    return () => {
      alive.abort();
    };
  }, []);

  return life;
}

function useStatusReads(refresh: RestoreRead, polling: boolean) {
  useEffect(() => {
    void refresh();
  }, [refresh]);

  usePolling(polling, refresh);
}

async function acceptedStatus(
  signal: AbortSignal,
  accept: Accept,
  show: (view: RestoreStatus) => void,
): Promise<RestoreStatus | null> {
  const startedAt = Date.now();
  const next = await fetchRestoreStatus(signal);
  const publish: Publish = (switching) => {
    if (signal.aborted || !switching()) return false;

    show(next);

    return true;
  };

  return !signal.aborted && (await accept(next, startedAt, Date.now(), publish)) ? next : null;
}

function useStatus(accept: Accept) {
  const [observed, setObserved] = useState<Observed | null>(null);
  const reconciliation = useReconciling(observed);
  const { reconcile } = reconciliation;
  const [loadFailed, setLoadFailed] = useState(false);
  const ticket = useTicket();
  const accepting = useLatest(accept);
  const view = observed?.view ?? null;
  const life = useLifetime();

  const refresh = useCallback(async (): Promise<StatusRead> => {
    const owner = life.current;

    if (owner === null || owner.signal.aborted) return SUPERSEDED;

    const signal = AbortSignal.any([ticket.take(), owner.signal]);

    try {
      const next = await acceptedStatus(signal, accepting.current, (shown) => {
        setObserved({ view: shown });
        setLoadFailed(false);
      });

      if (signal.aborted) return SUPERSEDED;

      if (next === null) {
        reconcile(null);

        return SUPERSEDED;
      }

      return { kind: "read", view: next };
    } catch {
      if (signal.aborted) return SUPERSEDED;

      setLoadFailed(true);

      return { kind: "failed" };
    }
  }, [life, ticket, accepting, reconcile]);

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
    async (view, startedAt, arrivedAt, publish) => {
      const observed = { database: view.database, startedAt, arrivedAt };

      if (view.database === name || (view.state !== "none" && view.id === followed)) {
        return adopt(observed, publish);
      }

      const later = await whenLater(observed, () => publish(() => true));

      if (later) recheck();

      return later;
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

    if (
      reconciling.id === null ||
      view.state === "none" ||
      view.id !== reconciling.id ||
      view.database === name
    ) {
      settle(null);
    }
  }, [observed, reconciling, name, settle]);
}

type EndingAction = "cancel" | "resume";
type Action = "choose" | EndingAction;

const FAILED = {
  choose: RESTORE_TEXT.failed,
  cancel: RESTORE_TEXT.cancelFailed,
  resume: RESTORE_TEXT.resumeFailed,
} as const satisfies Record<Action, string>;

const FAILED_UPLOAD: Outcome = { kind: "error", text: FAILED.choose };

function useEnding(
  latest: Readonly<RefObject<RestoreStatus | null>>,
  refresh: RestoreRead,
  run: RunAction<Action>,
  follow: (id: number) => void,
  reconcile: (id: number) => void,
) {
  const end = useCallback(
    (action: EndingAction, request: (id: number) => Promise<void>) => {
      const current = latest.current;

      if (current === null || current.state === "none" || current.state === "done") return;

      const { id } = current;

      follow(id);
      void run(action, async () => {
        const answered = await request(id).then(
          () => true,
          () => false,
        );

        if (!answered) {
          const now = await refresh();

          if (now.kind !== "read") reconcile(id);
          if (now.kind !== "read" || now.view.state === current.state) {
            return { kind: "error", text: FAILED[action] };
          }

          reconcile(id);

          return null;
        }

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

function useUploadOfEarlierVisit(
  database: string,
  {
    run,
    refresh,
    follow,
  }: Readonly<{
    run: RunAction<Action>;
    refresh: RestoreRead;
    follow: (id: number) => void;
  }>,
) {
  const join = useEffectEvent(() => {
    const upload = runningUpload();

    if (upload === null || upload.database !== database) return;

    if (upload.id !== null) follow(upload.id);

    void run("choose", async () => {
      const outcome = await upload.ended.catch(() => FAILED_UPLOAD);
      const now = await refresh();

      return now.kind === "read" && now.view.state === "running" ? null : outcome;
    });
  });

  useEffect(() => {
    join();
  }, []);
}

export function useRestore() {
  const [followed, follow] = useState<number | null>(null);
  const accept = useAccept(followed);
  const { observed, view, loadFailed, refresh, reconciling, reconcile, settle } = useStatus(accept);
  const upload = useSyncExternalStore(watchUpload, runningUpload);
  const { flow, run } = useActionFlow<Action>(FAILED);
  const latest = useLatest(view);
  const { cancel, resume } = useEnding(latest, refresh, run, follow, reconcile);
  const database = useRestoredLibrary(observed, followed);
  const known = uploadKnown(view);

  useReconciled(observed, reconciling, database, settle);

  const choose = useCallback(
    (file: Readonly<File>) => {
      void run("choose", async () => {
        try {
          return await keepUpload(database, (report) =>
            uploadZip(database, file, latest.current, {
              progress: report.progress,
              refresh,
              follow: (id) => {
                report.follow(id);
                follow(id);
              },
              reconcile,
            }),
          );
        } catch {
          await refresh();

          return { kind: "error", text: FAILED.choose } as const;
        }
      });
    },
    [database, latest, refresh, run, reconcile],
  );

  useUploadOfEarlierVisit(database, { run, refresh, follow });

  const idle = upload === null && runningAction(flow) === null;
  const seenAgain = useCallback(() => {
    if (idle) void refresh();
  }, [idle, refresh]);

  useReadAgain(seenAgain);

  const progress = upload?.progress ?? null;

  return useMemo(
    () => ({
      view,
      loadFailed,
      refresh,
      progress,
      acting: runningAction(flow),
      result: outcomeOf(flow),
      known,
      choose,
      cancel,
      resume,
    }),
    [view, loadFailed, refresh, progress, flow, known, choose, cancel, resume],
  );
}
