import { useState } from "react";

import type { DailyCopy } from "../../../src/core/contract/daily-copy-contract.ts";
import type { ExportStatus } from "../../../src/core/contract/export-contract.ts";
import { viewOf } from "../base/loaded.ts";
import type { Loaded } from "../base/loaded.ts";
import { Alert } from "../kit/Alert.tsx";
import { Part } from "../kit/SettingParts.tsx";
import { DailyCopyBlock } from "./DailyCopyBlock.tsx";
import { EXPORT_TEXT } from "./export-text.ts";
import { ExportForm } from "./ExportForm.tsx";
import { RestoreBlock } from "./RestoreBlock.tsx";
import { backupState } from "./setting-state.ts";
import { SettingsSection } from "./SettingsSection.tsx";
import { useRestore } from "./use-restore.ts";

export function BackupSection({
  initial,
  dailyCopy,
}: Readonly<{
  initial: Loaded<ExportStatus> | undefined;
  dailyCopy: Loaded<DailyCopy> | undefined;
}>) {
  const restore = useRestore();
  const [now] = useState(Date.now);
  const [saved, setSaved] = useState<ExportStatus | null>(null);
  const view = saved ?? viewOf(initial);
  const copy = viewOf(dailyCopy);
  const pending = initial === undefined || dailyCopy === undefined;

  return (
    <SettingsSection
      id="backup"
      state={pending ? null : backupState(restore.view, view, copy, now)}
    >
      <DailyCopyBlock view={copy} now={now} />
      <Part name={EXPORT_TEXT.partTitle} help={EXPORT_TEXT.help}>
        {view === null ? (
          <Alert text={EXPORT_TEXT.loadFailed} />
        ) : (
          <ExportForm view={view} changed={setSaved} restoreRead={restore.refresh} />
        )}
      </Part>
      <RestoreBlock restore={restore} />
    </SettingsSection>
  );
}
