import { useCallback, useMemo } from "react";

import type { ExportStatus } from "../../../src/core/contract/export-contract.ts";
import { usePolling } from "../base/use-polling.ts";
import { useTicket } from "../base/use-ticket.ts";
import type { Ticket } from "../base/use-ticket.ts";
import { outcomeOf, useAction, useActionFlow } from "../kit/use-settings-action.ts";
import type { Outcome, Task } from "../kit/use-settings-action.ts";
import { deleteExport, fetchExportStatus, startExport } from "./export-api.ts";
import { EXPORT_TEXT } from "./export-text.ts";
import type { RestoreRead } from "./use-restore.ts";

type Action = "start" | "stop" | "remove";

const FAILED = {
  start: EXPORT_TEXT.startFailed,
  stop: EXPORT_TEXT.stopFailed,
  remove: EXPORT_TEXT.removeFailed,
} as const satisfies Record<Action, string>;

type Changed = (view: ExportStatus) => void;

function useReader(changed: Changed, ticket: Ticket) {
  return useCallback(async (): Promise<ExportStatus | null> => {
    const signal = ticket.take();

    try {
      const view = await fetchExportStatus(signal);

      if (signal.aborted) return null;

      changed(view);

      return view;
    } catch (cause) {
      if (signal.aborted) return null;

      throw cause;
    }
  }, [changed, ticket]);
}

const HELD_START: Outcome = { kind: "error", text: EXPORT_TEXT.startRestoring };

type Refresh = () => Promise<ExportStatus | null>;

type Landed = (view: Readonly<ExportStatus>) => boolean;

async function lostAnswer(refresh: Refresh, landed: Landed, text: string): Promise<Outcome | null> {
  const view = await refresh().catch(() => null);

  return view !== null && landed(view) ? null : { kind: "error", text };
}

async function refreshed(refresh: Refresh): Promise<Outcome | null> {
  try {
    await refresh();

    return null;
  } catch {
    return { kind: "error", text: EXPORT_TEXT.loadFailed };
  }
}

function startTask(ticket: Ticket, refresh: Refresh, restoreRead: RestoreRead): Task {
  return async () => {
    ticket.take();

    const answer = await startExport().catch(() => null);

    if (answer === null) {
      return lostAnswer(refresh, ({ state }) => state === "running", FAILED.start);
    }

    if (answer === "restoring") {
      await restoreRead();

      return HELD_START;
    }

    return refreshed(refresh);
  };
}

function removalTask(id: number | null, ticket: Ticket, refresh: Refresh, failed: string): Task {
  return async () => {
    ticket.take();

    if (id === null) return refreshed(refresh);

    const answered = await deleteExport(id).then(
      () => true,
      () => false,
    );

    return answered
      ? refreshed(refresh)
      : lostAnswer(refresh, (now) => now.state === "none" || now.id !== id, failed);
  };
}

export function useBackup(view: ExportStatus, changed: Changed, restoreRead: RestoreRead) {
  const { flow, run } = useActionFlow<Action>(FAILED);
  const ticket = useTicket();
  const id = view.state === "none" ? null : view.id;
  const refresh = useReader(changed, ticket);

  usePolling(view.state === "running", refresh);

  const start = useAction({
    run,
    action: "start",
    task: useMemo(() => startTask(ticket, refresh, restoreRead), [ticket, refresh, restoreRead]),
  });

  const stop = useAction({
    run,
    action: "stop",
    task: useMemo(() => removalTask(id, ticket, refresh, FAILED.stop), [id, ticket, refresh]),
  });
  const remove = useAction({
    run,
    action: "remove",
    task: useMemo(() => removalTask(id, ticket, refresh, FAILED.remove), [id, ticket, refresh]),
  });

  return {
    busy: flow.kind === "running" ? flow.action : null,
    result: outcomeOf(flow),
    start,
    stop,
    remove,
  };
}
