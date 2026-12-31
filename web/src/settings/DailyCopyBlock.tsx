import type { DailyCopy } from "../../../src/core/contract/daily-copy-contract.ts";
import { keyed } from "../base/keyed.ts";
import { useToday } from "../base/today.ts";
import { Alert } from "../kit/Alert.tsx";
import {
  BACKUP_PART,
  SETTING_NOTE,
  SETTING_PROBLEM,
  SettingGuide,
  SettingHeading,
} from "../kit/SettingParts.tsx";
import { DAILY_COPY_GUIDE_URL, DAILY_COPY_TEXT, dailyCopyLabel } from "./daily-copy-text.ts";

type Problems = Readonly<{ problems: ReadonlyArray<string> }>;

function Status({ view, problems }: Problems & Readonly<{ view: DailyCopy }>) {
  const now = useToday();

  return (
    <>
      <p className={`${SETTING_NOTE} wrap-anywhere`}>{dailyCopyLabel(view, now)}</p>
      {keyed(problems).map(({ key, text }) => (
        <p key={key} className={`${SETTING_PROBLEM} wrap-anywhere`}>
          {text}
        </p>
      ))}
      {view.state === "not-set-up" ? (
        <SettingGuide to={DAILY_COPY_GUIDE_URL}>{DAILY_COPY_TEXT.guideLink}</SettingGuide>
      ) : null}
    </>
  );
}

export function DailyCopyBlock({
  view,
  problems,
}: Problems & Readonly<{ view: DailyCopy | null }>) {
  return (
    <div className={BACKUP_PART}>
      <SettingHeading name={DAILY_COPY_TEXT.partTitle} help={DAILY_COPY_TEXT.help} />
      {view === null ? (
        <Alert text={DAILY_COPY_TEXT.loadFailed} />
      ) : (
        <Status view={view} problems={problems} />
      )}
    </div>
  );
}
