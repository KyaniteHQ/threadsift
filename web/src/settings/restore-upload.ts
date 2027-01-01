import { partsOf } from "../../../src/core/contract/restore-contract.ts";
import type { RestoreStatus } from "../../../src/core/contract/restore-contract.ts";
import type { Outcome } from "../kit/use-settings-action.ts";
import { createRestore, sendPart, startRestore } from "./restore-api.ts";
import type { PartAnswer } from "./restore-api.ts";
import { knowsFingerprint, matchFingerprint, rememberFingerprint } from "./restore-fingerprint.ts";
import { RESTORE_TEXT, refusalLabel } from "./restore-text.ts";

export type Progress =
  | Readonly<{ kind: "sending"; sent: number; parts: number }>
  | Readonly<{ kind: "checking" }>;

export type StatusRead =
  | Readonly<{ kind: "read"; view: RestoreStatus }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{ kind: "superseded" }>;

export type RestoreRead = () => Promise<StatusRead>;

export interface UploadSteps {
  readonly progress: (progress: Progress) => void;
  readonly refresh: RestoreRead;
  readonly follow: (id: number) => void;
  readonly reconcile: (id: number) => void;
}

type Chosen = Readonly<Pick<File, "name" | "size" | "lastModified" | "slice">>;

type Uploading = Extract<RestoreStatus, { state: "uploading" }>;

type Target = Readonly<Pick<Uploading, "id" | "parts" | "partBytes" | "received">>;

type Prepared =
  | Readonly<{ kind: "ready"; target: Target }>
  | Readonly<{ kind: "stop"; outcome: Outcome | null }>;

function failure(text: string): Outcome {
  return { kind: "error", text };
}

function resumed(database: string, file: Chosen, view: Uploading): Prepared {
  const { id, parts, partBytes, received } = view;

  if (view.database !== database) {
    return { kind: "stop", outcome: failure(refusalLabel("restore-open")) };
  }

  const match = matchFingerprint(database, id, file);

  if (match === "unknown") return { kind: "stop", outcome: null };

  if (file.size !== view.bytes || match === "other") {
    return { kind: "stop", outcome: failure(RESTORE_TEXT.wrongFile) };
  }

  rememberFingerprint(database, id, file);

  return { kind: "ready", target: { id, parts, partBytes, received } };
}

async function prepare(
  database: string,
  file: Chosen,
  view: RestoreStatus | null,
  refresh: UploadSteps["refresh"],
): Promise<Prepared> {
  if (view?.state === "uploading") return resumed(database, file, view);

  const created = await createRestore(file.size, partsOf(file.size));

  if (created.kind === "refused") {
    const current = created.code === "restore-open" ? await refresh() : null;

    return current?.kind === "read" && current.view.state === "uploading"
      ? resumed(database, file, current.view)
      : { kind: "stop", outcome: failure(refusalLabel(created.code)) };
  }

  const { id, partBytes } = created;

  rememberFingerprint(database, id, file);

  return {
    kind: "ready",
    target: { id, partBytes, parts: partsOf(file.size, partBytes), received: [] },
  };
}

type Sent = PartAnswer | Readonly<{ kind: "lost" }>;

function stopLabel(sent: Exclude<Sent, { kind: "sent" }>): string {
  switch (sent.kind) {
    case "refused":
      return refusalLabel(sent.code);
    case "proxy-limit":
      return RESTORE_TEXT.proxyLimit;
    case "lost":
      return RESTORE_TEXT.uploadFailed;
    default:
      return sent satisfies never;
  }
}

async function sendOnce(id: number, part: number, bytes: Readonly<Blob>): Promise<Sent> {
  try {
    return await sendPart(id, part, bytes);
  } catch {
    return { kind: "lost" };
  }
}

function missingParts({ parts, received }: Target): ReadonlyArray<number> {
  const have = new Set(received);

  return Array.from({ length: parts }, (_, at) => at + 1).filter((part) => !have.has(part));
}

async function sendMissing(
  file: Chosen,
  target: Target,
  progress: UploadSteps["progress"],
): Promise<Sent> {
  for (const [at, part] of missingParts(target).entries()) {
    const start = (part - 1) * target.partBytes;
    // oxlint-disable-next-line eslint/no-await-in-loop -- Parts go one after the other, so a lost part ends the upload at the first one missing.
    const sent = await sendOnce(target.id, part, file.slice(start, start + target.partBytes));

    if (sent.kind !== "sent") return sent;

    progress({ kind: "sending", sent: target.received.length + at + 1, parts: target.parts });
  }

  return { kind: "sent" };
}

async function startedFrom(
  { id }: Target,
  { refresh, reconcile }: UploadSteps,
): Promise<Outcome | null> {
  const started = await startRestore(id).catch(() => null);

  if (started === null) {
    const now = await refresh();

    if (now.kind !== "read") reconcile(id);
    if (now.kind !== "read" || now.view.state === "uploading") return failure(RESTORE_TEXT.failed);

    reconcile(id);

    return null;
  }

  if (started.kind === "started") reconcile(id);

  const next = await refresh();

  if (started.kind === "started" || (next.kind === "read" && next.view.state === "failed")) {
    return null;
  }

  return failure(refusalLabel(started.code));
}

export function uploadKnown(view: Readonly<RestoreStatus> | null): boolean {
  return view?.state !== "uploading" || knowsFingerprint(view.database, view.id);
}

export async function uploadZip(
  database: string,
  file: Chosen,
  view: RestoreStatus | null,
  steps: UploadSteps,
): Promise<Outcome | null> {
  const prepared = await prepare(database, file, view, steps.refresh);

  if (prepared.kind === "stop") return prepared.outcome;

  const { target } = prepared;

  steps.follow(target.id);
  steps.progress({ kind: "sending", sent: target.received.length, parts: target.parts });

  const sent = await sendMissing(file, target, steps.progress);

  if (sent.kind !== "sent") {
    await steps.refresh();

    return failure(stopLabel(sent));
  }

  steps.progress({ kind: "checking" });

  return startedFrom(target, steps);
}
