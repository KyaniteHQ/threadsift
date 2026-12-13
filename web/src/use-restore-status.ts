import { useCallback, useEffect, useRef, useState } from "react";

import type { RestoreStatus } from "../../src/core/contract/restore-contract.ts";
import type { Publish } from "./database-context.ts";
import { fetchRestoreStatus } from "./restore-api.ts";
import { lostAnswerRecovery } from "./restore-recovery.ts";
import type { IssuedFrom, Recovery } from "./restore-recovery.ts";
import type { StatusRead } from "./restore-upload.ts";
import { useLatest } from "./use-latest.ts";
import { usePolling } from "./use-polling.ts";
import { useTicket } from "./use-ticket.ts";

const SUPERSEDED: StatusRead = { kind: "superseded" };

const DISCARDED: StatusRead = { kind: "discarded" };

export interface Observed {
  readonly view: RestoreStatus;
}

export interface Reconciling {
  readonly id: number | null;
  readonly after: Observed | null;
}

export type Accept = (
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

function useRecovery(read: () => Promise<StatusRead>) {
  const [recovering, setRecovering] = useState(false);
  const current = useRef<Recovery | null>(null);
  const reading = useLatest(read);
  const recover = useCallback(
    (id: number, from: IssuedFrom): Promise<void> => {
      current.current?.stop();

      const recovery = lostAnswerRecovery(
        { id, from },
        () => reading.current(),
        () => {
          if (current.current !== recovery) return;

          current.current = null;
          setRecovering(false);
        },
      );

      current.current = recovery;
      setRecovering(true);

      return recovery.start();
    },
    [reading],
  );
  const inRecovery = useCallback(() => current.current !== null, []);

  useEffect(
    () => () => {
      current.current?.stop();
    },
    [],
  );

  return { recovering, recover, inRecovery };
}

function useStatusReads(
  refresh: () => Promise<StatusRead>,
  view: RestoreStatus | null,
  reconciling: boolean,
  recovering: boolean,
) {
  useEffect(() => {
    const load = async (): Promise<void> => {
      await refresh();
    };

    void load();
  }, [refresh]);

  const running = view?.state === "running" || view?.state === "cancelling";

  usePolling((running || reconciling) && !recovering, refresh);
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

function useStatusRead(accept: Accept, show: (view: RestoreStatus) => void) {
  const ticket = useTicket();
  const accepting = useLatest(accept);
  const [loadFailed, setLoadFailed] = useState(false);

  const read = useCallback(async (): Promise<StatusRead> => {
    const signal = ticket.take();

    try {
      const next = await acceptedStatus(signal, accepting.current, (shown) => {
        show(shown);
        setLoadFailed(false);
      });

      if (signal.aborted) return SUPERSEDED;

      return next === null ? DISCARDED : { kind: "read", view: next };
    } catch {
      if (signal.aborted) return SUPERSEDED;

      setLoadFailed(true);

      return { kind: "failed" };
    }
  }, [ticket, accepting, show]);

  return { read, loadFailed };
}

export function useStatus(accept: Accept) {
  const [observed, setObserved] = useState<Observed | null>(null);
  const reconciliation = useReconciling(observed);
  const { reconcile } = reconciliation;
  const show = useCallback((view: RestoreStatus) => {
    setObserved({ view });
  }, []);
  const { read, loadFailed } = useStatusRead(accept, show);
  const { recovering, recover, inRecovery } = useRecovery(read);
  const view = observed?.view ?? null;

  const refresh = useCallback(async (): Promise<StatusRead> => {
    const outcome = await read();

    if (outcome.kind === "discarded" && !inRecovery()) reconcile(null);

    return outcome;
  }, [read, inRecovery, reconcile]);

  useStatusReads(refresh, view, reconciliation.reconciling !== null, recovering);

  return {
    observed,
    view,
    loadFailed: view === null && loadFailed,
    refresh,
    recover,
    ...reconciliation,
  };
}
