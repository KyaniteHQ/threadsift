import { useCallback, useEffect, useState } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import type { RestoreStatus } from "../../src/core/contract/restore-contract.ts";
import type { Publish } from "./database-context.ts";
import { fetchRestoreStatus } from "./restore-api.ts";
import type { StatusRead } from "./restore-upload.ts";
import { useLatest } from "./use-latest.ts";
import { usePolling } from "./use-polling.ts";
import { useTicket } from "./use-ticket.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "./write-deadlines.ts";

const SUPERSEDED: StatusRead = { kind: "superseded" };

export interface Observed {
  readonly view: RestoreStatus;
}

export interface Reconciling {
  readonly id: number | null;
  readonly after: Observed | null;
}

export type IssuedFrom = Exclude<RestoreStatus["state"], "none">;

interface Recovery {
  readonly id: number;
  readonly from: IssuedFrom;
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

function stillIssuedFrom(view: RestoreStatus, { id, from }: Readonly<Recovery>): boolean {
  return view.state !== "none" && view.state === from && view.id === id;
}

function useRecovery() {
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const recover = useCallback((id: number, from: IssuedFrom) => {
    setRecovery({ id, from });
  }, []);
  const observe = useCallback((view: RestoreStatus) => {
    setRecovery((current) => (current === null || stillIssuedFrom(view, current) ? current : null));
  }, []);

  useEffect(() => {
    if (recovery === null) return NOTHING;

    const timer = window.setTimeout(() => {
      setRecovery((current) => (current === recovery ? null : current));
    }, DATABASE_WRITE_DEADLINE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [recovery]);

  return { recovering: recovery !== null, recover, observe };
}

function useStatusReads(
  refresh: () => Promise<StatusRead>,
  view: RestoreStatus | null,
  waiting: boolean,
) {
  useEffect(() => {
    const load = async (): Promise<void> => {
      await refresh();
    };

    void load();
  }, [refresh]);

  usePolling(view?.state === "running" || view?.state === "cancelling" || waiting, refresh);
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

export function useStatus(accept: Accept) {
  const [observed, setObserved] = useState<Observed | null>(null);
  const reconciliation = useReconciling(observed);
  const { reconcile } = reconciliation;
  const { recovering, recover, observe } = useRecovery();
  const [loadFailed, setLoadFailed] = useState(false);
  const ticket = useTicket();
  const accepting = useLatest(accept);
  const view = observed?.view ?? null;

  const refresh = useCallback(async (): Promise<StatusRead> => {
    const signal = ticket.take();

    try {
      const next = await acceptedStatus(signal, accepting.current, (shown) => {
        setObserved({ view: shown });
        observe(shown);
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
  }, [ticket, accepting, reconcile, observe]);

  useStatusReads(refresh, view, reconciliation.reconciling !== null || recovering);

  return {
    observed,
    view,
    loadFailed: view === null && loadFailed,
    refresh,
    recover,
    ...reconciliation,
  };
}
