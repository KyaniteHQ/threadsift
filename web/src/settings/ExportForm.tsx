import { useState } from "react";

import type { ExportStatus } from "../../../src/core/contract/export-contract.ts";
import { itemPath } from "../../../src/core/contract/item-path.ts";
import { UNTITLED } from "../../../src/core/contract/reader-text.ts";
import { keyed } from "../base/keyed.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { SETTING_ACTIONS, SETTING_LINK, SETTING_NOTE } from "../kit/SettingParts.tsx";
import { SettingsResult } from "../kit/SettingsForm.tsx";
import { MAIN_BUTTON, SwapButton } from "../kit/SwapButton.tsx";
import { BackupFailure, BackupNote, BackupState } from "./BackupState.tsx";
import { exportDownloadAddress } from "./export-api.ts";
import {
  EXPORT_TEXT,
  failureLabel,
  openItemsLabel,
  oversizeLabel,
  progressLabel,
  readyDetailLabel,
} from "./export-text.ts";
import { useRestoreFlow } from "./restore-context.tsx";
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
      return openItemsLabel(view.openItems);
    case "ready":
      return (
        openItemsLabel(view.openItems) ??
        (view.suppliedDigests || view.pendingPages ? EXPORT_TEXT.pendingInput : null)
      );
    default:
      return view satisfies never;
  }
}

interface Fault {
  readonly warnings: ReadonlyArray<string>;
  readonly items: Extract<ExportStatus, { state: "ready" }>["refusedItems"];
}

function faultOf(view: ExportStatus): Fault {
  if (view.state !== "ready") return { warnings: [], items: [] };
  if (view.refusedRecords > 0) return { warnings: [EXPORT_TEXT.refused], items: view.refusedItems };
  if (view.incompleteFiles === 0) return { warnings: [], items: [] };

  return { warnings: [EXPORT_TEXT.incomplete], items: view.incompleteItems };
}

function warningsOf(view: ExportStatus): ReadonlyArray<string> {
  if (view.state !== "ready") return [];

  const oversize = oversizeLabel(view);

  return [...faultOf(view).warnings, ...(oversize === null ? [] : [oversize])];
}

function FaultyItems({ view }: Readonly<{ view: ExportStatus }>) {
  const { items } = faultOf(view);

  if (items.length === 0) return null;

  return (
    <ul role="list" className="m-0 flex list-none flex-col items-start gap-s2 p-0">
      {items.map(({ id, title }) => (
        <li key={id}>
          <InternalLink className={SETTING_LINK} to={itemPath(id)}>
            <span dir="auto" className="wrap-anywhere">
              {title ?? UNTITLED}
            </span>
          </InternalLink>
        </li>
      ))}
    </ul>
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
            {detail === null ? null : <p className={SETTING_NOTE}>{detail}</p>}
            {open === null ? null : <p className={SETTING_NOTE}>{open}</p>}
            {keyed(warnings).map(({ key, text }) => (
              <p key={key} className={SETTING_NOTE} aria-hidden={announced || undefined}>
                {text}
              </p>
            ))}
          </>
        )}
      </BackupState>
      <FaultyItems view={view} />
      <BackupFailure text={view.state === "failed" ? failureLabel(view.failure) : null} />
    </>
  );
}

function DownloadLink({ id, onPress }: Readonly<{ id: number; onPress: (id: number) => void }>) {
  return (
    <a
      className={MAIN_BUTTON}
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

export function ExportForm({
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
      <div className={SETTING_ACTIONS}>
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
            tone="quiet"
          />
        ) : null}
      </div>
      <BackupNote text={downloading ? EXPORT_TEXT.downloading : null} />
      <SettingsResult outcome={result} />
    </>
  );
}
