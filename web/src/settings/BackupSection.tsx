import { useState } from "react";

import type { ExportStatus } from "../../../src/core/contract/export-contract.ts";
import { backupException } from "../base/setting-exceptions.ts";
import { Alert } from "../kit/Alert.tsx";
import { BACKUP_PART, SettingHeading } from "../kit/SettingParts.tsx";
import { EXPORT_TEXT } from "./export-text.ts";
import { ExportForm } from "./ExportForm.tsx";
import { SettingException } from "./LoadedSection.tsx";
import { useRestoreFlow } from "./restore-context.tsx";
import { RestoreBlock } from "./RestoreBlock.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { SettingsSection } from "./SettingsSection.tsx";

export function BackupSection({
  initial,
}: Readonly<{ initial: Loaded<ExportStatus> | undefined }>) {
  const restore = useRestoreFlow();
  const [saved, setSaved] = useState<ExportStatus | null>(null);
  const view = saved ?? (initial?.kind === "ready" ? initial.view : null);

  return (
    <SettingsSection id="backup" pending={initial === undefined}>
      <SettingException exception={backupException(restore.view, view)} />
      <div className="grid grid-cols-2 items-start gap-x-s6 gap-y-s5 medium:grid-cols-1">
        <div className={BACKUP_PART}>
          <SettingHeading name={EXPORT_TEXT.partTitle} help={EXPORT_TEXT.help} />
          {view === null ? (
            <Alert text={EXPORT_TEXT.loadFailed} />
          ) : (
            <ExportForm view={view} changed={setSaved} />
          )}
        </div>
        <RestoreBlock restore={restore} />
      </div>
    </SettingsSection>
  );
}
