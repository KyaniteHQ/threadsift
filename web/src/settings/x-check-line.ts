import type {
  XApiSettingsView,
  XCheckFailure,
  XCheckRunView,
} from "../../../src/core/contract/x-api-contract.ts";
import { filled } from "../base/filled.ts";
import { ageLabel } from "../base/saved-label.ts";
import {
  CHECK_REASONS,
  X_API_TEXT as copy,
  dailyCheckReason,
  overDaysText,
} from "../base/x-api-text.ts";

export type CheckTrigger = "schedule" | "manual";

interface CheckLine {
  readonly text: string;
  readonly detail: string;
}

export const CHECK_NAMES = { schedule: copy.lastCheck, manual: copy.checkNow } as const;

const PART_TEXT = { all: "", old: copy.partOld, recent: copy.partRecent } as const;

export function runOf(
  { check }: Readonly<XApiSettingsView>,
  trigger: CheckTrigger,
): Readonly<XCheckRunView> {
  return trigger === "schedule" ? check.scheduled : check.manual;
}

function sentences(...texts: ReadonlyArray<string>): string {
  return texts.filter((text) => text !== "").join(" ");
}

function progressText({ looked, ids }: Readonly<XCheckRunView>, trigger: CheckTrigger): string {
  return trigger === "schedule"
    ? copy.stateWaiting
    : filled(copy.stateProgress, { looked: String(looked), ids: String(ids) });
}

function reasonText(
  reason: XCheckFailure,
  trigger: CheckTrigger,
  { check, checkLimitMicros }: Readonly<XApiSettingsView>,
): string {
  return trigger === "manual"
    ? CHECK_REASONS[reason]
    : dailyCheckReason(reason, {
        posts: check.storedPosts,
        limitMicros: checkLimitMicros,
        spentMicros: check.spentTodayMicros,
      });
}

function daysText(
  { check, checkLimitMicros }: Readonly<XApiSettingsView>,
  trigger: CheckTrigger,
): string {
  return trigger === "schedule" ? overDaysText(check.storedPosts, checkLimitMicros) : "";
}

function endedLine(
  spend: Readonly<XApiSettingsView>,
  trigger: CheckTrigger,
  endedAt: number,
  now: number,
): CheckLine {
  const run = runOf(spend, trigger);
  const name = CHECK_NAMES[trigger];
  const day = ageLabel(endedAt, now);
  const when = `${new Date(endedAt).toISOString().slice(0, 16).replace("T", " ")} UTC`;

  if (run.state === "done") {
    const days = daysText(spend, trigger);

    return {
      text: filled(days === "" ? copy.stateDone : copy.stateDonePart, { name, day, days }),
      detail: filled(copy.doneDetail, {
        when,
        ids: String(run.ids),
        removed: String(run.removed),
        refreshed: String(run.refreshed),
      }),
    };
  }

  return {
    text: sentences(
      filled(copy.stateFailed, { name, day }),
      run.reason === null ? "" : reasonText(run.reason, trigger, spend),
      trigger === "schedule" ? copy.retryHourly : "",
    ),
    detail: filled(copy.failedDetail, { when }),
  };
}

export function checkLine(
  spend: Readonly<XApiSettingsView>,
  trigger: CheckTrigger,
  now: number,
): CheckLine | null {
  const run = runOf(spend, trigger);
  const part = trigger === "schedule" ? PART_TEXT[run.slice] : "";

  if (run.state === "never") return null;

  if (run.state === "running") {
    return { text: sentences(progressText(run, trigger), daysText(spend, trigger)), detail: part };
  }

  if (run.endedAt === null) return null;

  const { text, detail } = endedLine(spend, trigger, run.endedAt, now);

  return { text, detail: sentences(detail, part) };
}
