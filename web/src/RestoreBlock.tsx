import { use, useEffect, useState } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import type { Counts, RestoreStatus } from "../../src/core/contract/restore-contract.ts";
import { Alert } from "./Alert.tsx";
import { BackupFailure, BackupState } from "./BackupState.tsx";
import { FieldVoiceContext } from "./field-voice-context.ts";
import {
  RESTORE_TEXT,
  doneLabel,
  droppedLabel,
  failureLabel,
  interruptedLabel,
  refusalLabel,
  missingFilesLabel,
  openItemsLabel,
  queuedDigestsLabel,
  runningLabel,
  soFarLabel,
  uploadingLabel,
} from "./restore-text.ts";
import type { Progress } from "./restore-upload.ts";
import { BACKUP_PART, SETTING_ACTIONS, SETTING_NOTE, SettingHeading } from "./SettingParts.tsx";
import { SettingsResult } from "./SettingsForm.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useFilePicker } from "./use-file-picker.ts";
import type { useRestore } from "./use-restore.ts";

function total(counts: Counts): number {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

function statusLine(view: RestoreStatus, progress: Progress | null, known: boolean): string | null {
  if (progress?.kind === "sending") return uploadingLabel(progress.sent, progress.parts);

  if (progress?.kind === "checking") return RESTORE_TEXT.checking;

  switch (view.state) {
    case "running":
      return view.fileWait === null ? RESTORE_TEXT.running : RESTORE_TEXT.waitingStatus;
    case "cancelling":
      return RESTORE_TEXT.cancellingStatus;
    case "done":
      return RESTORE_TEXT.done;
    case "cancelled":
      return view.libraryEmpty ? RESTORE_TEXT.cancelled : RESTORE_TEXT.cancelledKept;
    case "uploading":
      if (view.legacyUpload === true) return refusalLabel("legacy-upload");

      return known ? null : RESTORE_TEXT.unknownFile;
    case "none":
    case "paused":
    case "cancel-failed":
    case "failed":
      return null;
    default:
      return view satisfies never;
  }
}

function FileWait({ text, entered }: Readonly<{ text: string; entered: boolean }>) {
  const voice = use(FieldVoiceContext);
  const announce = voice?.announce;
  const retract = voice?.retract;
  const [first] = useState(text);

  useEffect(() => {
    if (!entered) return NOTHING;
    announce?.(first);
    return () => retract?.(first);
  }, [announce, retract, first, entered]);

  return <p className={SETTING_NOTE}>{text}</p>;
}

function DoneDetail({ view }: Readonly<{ view: Extract<RestoreStatus, { state: "done" }> }>) {
  const openNotice = openItemsLabel(view.unfinished);

  return (
    <>
      <p className={SETTING_NOTE}>{doneLabel(view.restored["items"] ?? 0, total(view.restored))}</p>
      <p className={SETTING_NOTE}>{queuedDigestsLabel(view.queuedDigests)}</p>
      {openNotice === null ? null : <p className={SETTING_NOTE}>{openNotice}</p>}
      {total(view.dropped) > 0 ? (
        <p className={SETTING_NOTE}>{droppedLabel(total(view.dropped))}</p>
      ) : null}
      {view.missingFiles > 0 ? (
        <p className={SETTING_NOTE}>{missingFilesLabel(view.missingFiles)}</p>
      ) : null}
      <p className={SETTING_NOTE}>{RESTORE_TEXT.enterAgain}</p>
    </>
  );
}

function Detail({
  view,
  progress,
  known,
}: Readonly<{ view: RestoreStatus; progress: Progress | null; known: boolean }>) {
  const waitId = view.state === "running" && view.fileWait !== null ? view.id : null;
  const [initialWait, setInitialWait] = useState(waitId);
  if (initialWait !== null && initialWait !== waitId) setInitialWait(null);
  if (progress !== null) return null;

  switch (view.state) {
    case "uploading":
      if (view.legacyUpload === true || !known) return null;
      return <p className={SETTING_NOTE}>{interruptedLabel(view.received.length, view.parts)}</p>;
    case "running":
      if (view.fileWait !== null) {
        return (
          <FileWait entered={initialWait !== view.id} key={view.id} text={runningLabel(view)} />
        );
      }

      return (
        <p className={SETTING_NOTE}>
          {runningLabel(view)}
          {view.phase === "tables" ? ` ${soFarLabel(total(view.restored))}` : ""}
        </p>
      );
    case "done":
      return <DoneDetail view={view} />;
    case "none":
    case "paused":
    case "cancelling":
    case "cancel-failed":
    case "failed":
    case "cancelled":
      return null;
    default:
      return view satisfies never;
  }
}

type Ending = Readonly<{
  view: RestoreStatus;
  acting: ReturnType<typeof useRestore>["acting"];
  cancel: () => void;
  resume: () => void;
}>;

function Actions({ view, acting, cancel, resume }: Ending) {
  const canCancel =
    view.state === "uploading" ||
    view.state === "running" ||
    view.state === "paused" ||
    view.state === "cancel-failed" ||
    view.state === "failed";

  if (!canCancel) return null;

  const blocked = acting !== null;

  return (
    <div className={SETTING_ACTIONS}>
      {view.state === "paused" && view.resumable ? (
        <SwapButton
          label={RESTORE_TEXT.resume}
          busyLabel={RESTORE_TEXT.resuming}
          busy={acting === "resume"}
          blocked={blocked}
          type="button"
          onClick={resume}
          tone="outlined"
        />
      ) : null}
      <SwapButton
        label={RESTORE_TEXT.cancel}
        busyLabel={RESTORE_TEXT.cancelling}
        busy={acting === "cancel"}
        blocked={blocked}
        type="button"
        onClick={cancel}
        tone="quiet"
      />
    </div>
  );
}

function Picker({
  acting,
  choose,
}: Readonly<{ acting: Ending["acting"]; choose: (file: Readonly<File>) => void }>) {
  const { picker, open, read } = useFilePicker(choose, acting === null);

  return (
    <div className="imp-file">
      <SwapButton
        label={RESTORE_TEXT.choose}
        busyLabel={RESTORE_TEXT.uploadingButton}
        busy={acting === "choose"}
        blocked={acting !== null}
        type="button"
        onClick={open}
        tone="outlined"
      />
      <input
        ref={picker}
        type="file"
        hidden
        accept=".zip,application/zip"
        tabIndex={-1}
        onChange={read}
      />
    </div>
  );
}

function offersPicker(view: RestoreStatus, known: boolean): boolean {
  if (!view.libraryEmpty) return false;

  switch (view.state) {
    case "running":
    case "paused":
    case "cancelling":
    case "cancel-failed":
      return false;
    case "failed":
      return !view.holdsLibrary;
    case "uploading":
      return view.legacyUpload !== true && known;
    case "none":
    case "done":
    case "cancelled":
      return true;
    default:
      return view satisfies never;
  }
}

export function RestoreBlock({
  restore,
}: Readonly<{ restore: Readonly<ReturnType<typeof useRestore>> }>) {
  const { view, loadFailed, progress, acting, result, known, choose, cancel, resume } = restore;
  const busy = acting !== null;

  if (view === null) return <Alert text={loadFailed ? RESTORE_TEXT.loadFailed : null} />;

  if (view.state === "none" && !view.libraryEmpty && !busy) return null;

  const line = statusLine(view, progress, known);
  const working = progress !== null || view.state === "running" || view.state === "cancelling";

  return (
    <div className={BACKUP_PART}>
      <SettingHeading name={RESTORE_TEXT.partTitle} help={RESTORE_TEXT.help} />
      <BackupState working={working} text={line} phase={progress?.kind ?? view.state} />
      {progress?.kind === "sending" ? (
        <progress
          className="imp-bar"
          aria-label={RESTORE_TEXT.uploadProgress}
          max={progress.parts}
          value={progress.sent}
        />
      ) : null}
      <Detail view={view} progress={progress} known={known} />
      <BackupFailure text={progress === null ? failureLabel(view) : null} />
      {progress === null ? (
        <Actions view={view} acting={acting} cancel={cancel} resume={resume} />
      ) : null}
      {offersPicker(view, known) ? <Picker acting={acting} choose={choose} /> : null}
      <SettingsResult outcome={result} />
    </div>
  );
}
