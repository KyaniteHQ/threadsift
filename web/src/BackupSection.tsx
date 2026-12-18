import { useState } from "react";

import type { ExportStatus } from "../../src/core/contract/export-contract.ts";
import { BackupFailure, BackupNote, BackupState } from "./BackupState.tsx";
import { exportDownloadAddress } from "./export-api.ts";
import {
  EXPORT_TEXT,
  changedItemsLabel,
  failureLabel,
  openItemsLabel,
  oversizeLabel,
  progressLabel,
  readyDetailLabel,
} from "./export-text.ts";
import type { SectionSpec } from "./LoadedSection.tsx";
import { useRestoreFlow } from "./restore-context.tsx";
import { RestoreBlock } from "./RestoreBlock.tsx";
import { BACKUP_ID } from "./routing.ts";
import { SettingsResult } from "./SettingsForm.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useBackup } from "./use-backup.ts";

const STATUS_TEXT = {
  none: null,
  running: EXPORT_TEXT.running,
  ready: EXPORT_TEXT.ready,
  failed: null,
} as const satisfies Record<ExportStatus["state"], string | null>;

const STOP = { label: EXPORT_TEXT.stop, busyLabel: EXPORT_TEXT.stopping } as const;

const DELETE = { label: EXPORT_TEXT.remove, busyLabel: EXPORT_TEXT.removing } as const;

function detailOf(view: ExportStatus): string | null {
  switch (view.state) {
    case "none":
    case "failed":
      return null;
    case "running":
      return progressLabel(view.entries, view.dataBytes);
    case "ready":
      return readyDetailLabel(view.entries, view.zipBytes);
    default:
      return view satisfies never;
  }
}

function openOf(view: ExportStatus): string | null {
  switch (view.state) {
    case "none":
    case "failed":
      return null;
    case "running":
      return openItemsLabel(view.openItems, true);
    case "ready":
      return (
        openItemsLabel(view.openItems, view.recordsOpenWork) ??
        (view.pendingDigests || view.pendingPages ? EXPORT_TEXT.pendingInput : null)
      );
    default:
      return view satisfies never;
  }
}

function warningsOf(view: ExportStatus): ReadonlyArray<string> {
  if (view.state !== "ready") return [];

  return [changedItemsLabel(view.changedAfter), oversizeLabel(view.entries, view.zipBytes)].filter(
    (warning) => warning !== null,
  );
}

function State({ view }: Readonly<{ view: ExportStatus }>) {
  const detail = detailOf(view);
  const open = openOf(view);
  const status = STATUS_TEXT[view.state];
  const warnings = warningsOf(view);

  return (
    <>
      <BackupState
        phase={view.state}
        working={view.state === "running"}
        text={status}
        spoken={status === null ? null : [status, ...warnings].join(" ")}
      >
        {(announced) => (
          <>
            {detail === null ? null : <p className="ai-meta">{detail}</p>}
            {open === null ? null : <p className="ai-meta">{open}</p>}
            {warnings.map((warning) => (
              <p key={warning} className="ai-meta" aria-hidden={announced || undefined}>
                {warning}
              </p>
            ))}
          </>
        )}
      </BackupState>
      <BackupFailure text={view.state === "failed" ? failureLabel(view.failure) : null} />
    </>
  );
}

function DownloadLink({ id, onPress }: Readonly<{ id: number; onPress: (id: number) => void }>) {
  return (
    <a
      className="btn btn-acc"
      href={exportDownloadAddress(id)}
      download
      onClick={() => {
        onPress(id);
      }}
    >
      {EXPORT_TEXT.download}
    </a>
  );
}

function BackupForm({
  view,
  changed,
}: Readonly<{ view: ExportStatus; changed: (view: ExportStatus) => void }>) {
  const restore = useRestoreFlow();
  const { busy, result, start, stop, remove } = useBackup(view, changed, restore.refresh);
  const [pressed, setPressed] = useState<number | null>(null);
  const downloading = view.state === "ready" && view.id === pressed;
  const blocked = busy !== null;
  const startable = view.state === "none" || view.state === "failed";
  const removable = view.state === "ready" || view.state === "failed";
  const running = view.state === "running";
  const ending = running ? STOP : DELETE;

  return (
    <>
      <State view={view} />
      <div className="ai-actions">
        {startable ? (
          <SwapButton
            label={EXPORT_TEXT.start}
            busyLabel={EXPORT_TEXT.starting}
            busy={busy === "start"}
            blocked={blocked}
            type="button"
            onClick={start}
          />
        ) : null}
        {view.state === "ready" ? <DownloadLink id={view.id} onPress={setPressed} /> : null}
        {running || removable ? (
          <SwapButton
            label={ending.label}
            busyLabel={ending.busyLabel}
            busy={busy === (running ? "stop" : "remove")}
            blocked={blocked}
            type="button"
            onClick={running ? stop : remove}
            secondary
          />
        ) : null}
      </div>
      <BackupNote text={downloading ? EXPORT_TEXT.downloading : null} />
      <SettingsResult outcome={result} />
      <RestoreBlock restore={restore} />
    </>
  );
}

export const BACKUP_SECTION: SectionSpec<ExportStatus> = {
  id: BACKUP_ID,
  title: EXPORT_TEXT.sectionTitle,
  intro: EXPORT_TEXT.intro,
  loadFailed: EXPORT_TEXT.loadFailed,
  lead: <p>{EXPORT_TEXT.caution}</p>,
  Form: BackupForm,
};
