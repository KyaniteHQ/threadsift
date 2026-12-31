import type { DailyCopy } from "../../../src/core/contract/daily-copy-contract.ts";
import type { ExportStatus } from "../../../src/core/contract/export-contract.ts";
import type { Loaded } from "../base/loaded.ts";
import { backupException } from "../base/setting-exceptions.ts";
import { Alert } from "../kit/Alert.tsx";
import { BACKUP_PART, SettingHeading } from "../kit/SettingParts.tsx";
import { fetchDailyCopy } from "./daily-copy-api.ts";
import { dailyCopyProblems } from "./daily-copy-text.ts";
import { DailyCopyBlock } from "./DailyCopyBlock.tsx";
import { fetchExportStatus } from "./export-api.ts";
import { EXPORT_TEXT } from "./export-text.ts";
import { ExportForm } from "./ExportForm.tsx";
import { SettingException } from "./LoadedSection.tsx";
import { useRestoreFlow } from "./restore-context.tsx";
import { RestoreBlock } from "./RestoreBlock.tsx";
import { SettingsSection } from "./SettingsSection.tsx";
import { useFreshSection } from "./use-fresh-part.ts";

export function BackupSection({
  initial,
  dailyCopy,
}: Readonly<{
  initial: Loaded<ExportStatus> | undefined;
  dailyCopy: Loaded<DailyCopy> | undefined;
}>) {
  const restore = useRestoreFlow();
  const { view, apply } = useFreshSection(initial, fetchExportStatus);
  const { view: copy } = useFreshSection(dailyCopy, fetchDailyCopy);
  const copyProblems = dailyCopyProblems(copy);

  return (
    <SettingsSection id="backup" pending={initial === undefined || dailyCopy === undefined}>
      <SettingException exception={backupException(restore.view, view, copyProblems.length > 0)} />
      <div className="grid grid-cols-2 items-start gap-x-s6 gap-y-s5 medium:grid-cols-1">
        <div className={BACKUP_PART}>
          <SettingHeading name={EXPORT_TEXT.partTitle} help={EXPORT_TEXT.help} />
          {view === null ? (
            <Alert text={EXPORT_TEXT.loadFailed} />
          ) : (
            <ExportForm view={view} changed={apply} />
          )}
        </div>
        <RestoreBlock restore={restore} />
        <DailyCopyBlock view={copy} problems={copyProblems} />
      </div>
    </SettingsSection>
  );
}
