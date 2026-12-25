import type { XCheckRunView } from "../../../src/core/contract/x-api-contract.ts";
import { filled } from "../base/filled.ts";
import { ageLabel } from "../base/saved-label.ts";
import { CHECK_REASONS, X_API_TEXT as copy } from "../base/x-api-text.ts";

export type CheckTrigger = "schedule" | "manual";

interface CheckLine {
  readonly text: string;
  readonly detail: string;
}

export const CHECK_NAMES = { schedule: copy.lastCheck, manual: copy.checkNow } as const;

const PART_TEXT = { all: "", old: copy.partOld, recent: copy.partRecent } as const;

function sentences(...texts: ReadonlyArray<string>): string {
  return texts.filter((text) => text !== "").join(" ");
}

function progressText({ looked, ids }: Readonly<XCheckRunView>, trigger: CheckTrigger): string {
  return trigger === "schedule"
    ? copy.stateWaiting
    : filled(copy.stateProgress, { looked: String(looked), ids: String(ids) });
}

function endedLine(
  run: Readonly<XCheckRunView>,
  trigger: CheckTrigger,
  endedAt: number,
  now: number,
): CheckLine {
  const name = CHECK_NAMES[trigger];
  const day = ageLabel(endedAt, now);
  const when = `${new Date(endedAt).toISOString().slice(0, 16).replace("T", " ")} UTC`;

  if (run.state === "done") {
    return {
      text: filled(copy.stateDone, { name, day }),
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
      run.reason === null ? "" : CHECK_REASONS[run.reason],
      trigger === "schedule" ? copy.retryHourly : "",
    ),
    detail: filled(copy.failedDetail, { when }),
  };
}

export function checkLine(
  run: Readonly<XCheckRunView>,
  trigger: CheckTrigger,
  now: number,
): CheckLine | null {
  const part = trigger === "schedule" ? PART_TEXT[run.slice] : "";

  if (run.state === "never") return null;

  if (run.state === "running") return { text: progressText(run, trigger), detail: part };

  if (run.endedAt === null) return null;

  const { text, detail } = endedLine(run, trigger, run.endedAt, now);

  return { text, detail: sentences(detail, part) };
}
