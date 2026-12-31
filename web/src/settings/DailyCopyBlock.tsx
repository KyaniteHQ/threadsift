import type { DailyCopy } from "../../../src/core/contract/daily-copy-contract.ts";
import { keyed } from "../base/keyed.ts";
import { Alert } from "../kit/Alert.tsx";
import { PROBLEM_CLASS } from "../kit/form-class.ts";
import { GuideLink, Part } from "../kit/SettingParts.tsx";
import {
  DAILY_COPY_GUIDE_URL,
  DAILY_COPY_TEXT,
  dailyCopyLabel,
  dailyCopyProblems,
} from "./daily-copy-text.ts";

function Status({ view, now }: Readonly<{ view: DailyCopy; now: number }>) {
  return (
    <>
      <p className="wrap-anywhere">{dailyCopyLabel(view, now)}</p>
      {keyed(dailyCopyProblems(view)).map(({ key, text }) => (
        <p key={key} className={PROBLEM_CLASS}>
          {text}
        </p>
      ))}
      {view.state === "not-set-up" ? (
        <GuideLink to={DAILY_COPY_GUIDE_URL}>{DAILY_COPY_TEXT.guideLink}</GuideLink>
      ) : null}
    </>
  );
}

export function DailyCopyBlock({ view, now }: Readonly<{ view: DailyCopy | null; now: number }>) {
  return (
    <Part name={DAILY_COPY_TEXT.partTitle} help={DAILY_COPY_TEXT.help}>
      {view === null ? (
        <Alert text={DAILY_COPY_TEXT.loadFailed} />
      ) : (
        <Status view={view} now={now} />
      )}
    </Part>
  );
}
