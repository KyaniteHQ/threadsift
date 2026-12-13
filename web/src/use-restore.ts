import { useCallback, useEffect, useState } from "react";
import type { RefObject } from "react";

import type { RestoreStatus } from "../../src/core/contract/restore-contract.ts";
import { useLibraryDatabase } from "./database-context.ts";
import { whenLater } from "./database-storage.ts";
import { cancelRestore, resumeRestore } from "./restore-api.ts";
import type { ControlAnswer } from "./restore-api.ts";
import type { IssuedFrom } from "./restore-recovery.ts";
import { RESTORE_TEXT } from "./restore-text.ts";
import { uploadZip } from "./restore-upload.ts";
import type { Progress, StatusRead } from "./restore-upload.ts";
import { useLatest } from "./use-latest.ts";
import { useStatus } from "./use-restore-status.ts";
import type { Accept, Observed, Reconciling } from "./use-restore-status.ts";
import { outcomeOf, runningAction, useActionFlow } from "./use-settings-action.ts";
import type { RunAction } from "./use-settings-action.ts";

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
  recover: (id: number, from: IssuedFrom) => Promise<void>,
) {
  const end = useCallback(
    (action: "cancel" | "resume", request: (id: number) => Promise<ControlAnswer>) => {
      const current = latest.current;

      if (current === null || current.state === "none" || current.state === "done") return;

      const { id } = current;

      follow(id);
      void run(action, async () => {
        const sent = await request(id);

        if (sent.kind === "lost") {
          await recover(id, current.state);

          return { kind: "error", text: FAILED[action] };
        }

        reconcile(id);
        const next = await refresh();

        return next.kind === "failed" ? { kind: "error", text: RESTORE_TEXT.loadFailed } : null;
      });
    },
    [latest, refresh, run, follow, reconcile, recover],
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
  const { observed, view, loadFailed, refresh, recover, reconciling, reconcile, settle } =
    useStatus(accept);
  const [progress, setProgress] = useState<Progress | null>(null);
  const { flow, run } = useActionFlow<Action>(FAILED);
  const latest = useLatest(view);
  const { cancel, resume } = useEnding(latest, refresh, run, follow, reconcile, recover);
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
            recover,
          });
        } finally {
          setProgress(null);
        }
      };

      void run("choose", upload);
    },
    [database, latest, refresh, run, reconcile, recover],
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
