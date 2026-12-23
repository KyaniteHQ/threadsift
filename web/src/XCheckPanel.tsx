import {
  X_API_BATCH_ID_MICROS,
  X_API_POST_MICROS,
} from "../../src/core/contract/x-api-contract.ts";
import type { XCheckRunView } from "../../src/core/contract/x-api-contract.ts";
import { filled } from "./filled.ts";
import { SequencedAnnouncement } from "./SequencedAnnouncement.tsx";
import { SETTING_NOTE, SETTING_PROBLEM } from "./SettingParts.tsx";
import { SettingsActions, SettingsForm } from "./SettingsForm.tsx";
import type { ActionButton } from "./use-settings-action.ts";
import type { XAction, XControls } from "./x-api-form.ts";
import { CHECK_REASONS, X_API_TEXT as copy, xAmount } from "./x-api-text.ts";
import { runXCheck, X_API_SETTINGS } from "./x-api.ts";

const whenText = (at: number | null) =>
  at === null ? "" : `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;

const SLICE_TEXT = { all: "", old: copy.partOld, recent: copy.partRecent } as const;

function outcomeText(run: Readonly<XCheckRunView>, daily: boolean): string {
  switch (run.state) {
    case "never":
      return "";
    case "running":
      return daily
        ? copy.stateRunning
        : filled(copy.stateProgress, { looked: String(run.looked), ids: String(run.ids) });
    case "done":
      return filled(copy.stateDone, {
        when: whenText(run.endedAt),
        ids: String(run.ids),
        removed: String(run.removed),
        refreshed: String(run.refreshed),
      });
    case "failed":
      return filled(copy.stateFailed, {
        when: whenText(run.endedAt),
        reason: run.reason === null ? "" : CHECK_REASONS[run.reason],
      });
    default: {
      const exhaustive: never = run.state;

      return exhaustive;
    }
  }
}

function runText(run: Readonly<XCheckRunView>, daily: boolean): string {
  const retry = daily && run.state === "failed" ? copy.retryHourly : "";
  const part = daily && run.state !== "never" ? SLICE_TEXT[run.slice] : "";

  return [outcomeText(run, daily), part, retry].filter((text) => text !== "").join(" ");
}

function RunLine({
  label,
  run,
  daily,
}: Readonly<{ label: string; run: XCheckRunView; daily: boolean }>) {
  const line = run.state === "never" ? "" : `${label}: ${runText(run, daily)}`;

  return (
    <SequencedAnnouncement text={run.state === "running" ? "" : line} phase="check-ended">
      {() =>
        line === "" ? null : (
          <p className={run.state === "failed" ? SETTING_PROBLEM : SETTING_NOTE}>{line}</p>
        )
      }
    </SequencedAnnouncement>
  );
}

function useCheckSubmit({
  patch,
  run,
  reload,
}: Readonly<Pick<XControls, "patch" | "run" | "reload">>) {
  return () => {
    void run("check", async () => {
      const spend = await runXCheck();
      if (spend === "restoring") return { kind: "error", text: copy.checkRestoring };
      if (spend === "library-changed") {
        reload();
        return { kind: "error", text: copy.checkReplaced };
      }
      patch({ spend });

      return null;
    });
  };
}

const ABOUT_CHECK = filled(copy.checkHelp, {
  price: xAmount(X_API_POST_MICROS),
  batchPrice: xAmount(X_API_BATCH_ID_MICROS),
});

function needText({
  storedPosts,
  batchNeedMicros,
  needMicros,
}: XControls["view"]["spend"]["check"]) {
  return filled(copy.checkNeed, {
    posts: String(storedPosts),
    batchNeed: xAmount(batchNeedMicros),
    need: xAmount(needMicros),
  });
}

function buttonsOf({ token, check }: XControls["view"]["spend"]) {
  const running = check.manual.state === "running" ? copy.nowRunning : undefined;
  const hint = token === "saved" ? running : copy.checkNoToken;

  return [
    {
      action: "check",
      label: copy.checkNow,
      busyLabel: copy.checkingNow,
      blocked: hint !== undefined,
      hint,
      tone: "outlined",
      tip: `${needText(check)} ${ABOUT_CHECK}`,
    },
  ] as const satisfies ReadonlyArray<ActionButton<XAction>>;
}

export function XCheckPanel(props: Readonly<XControls>) {
  const { view, running } = props;
  const { check } = view.spend;
  const submit = useCheckSubmit(props);

  return (
    <SettingsForm
      noValidate
      action={`${X_API_SETTINGS}/check`}
      busy={running !== null}
      submit={submit}
    >
      <RunLine label={copy.dailyLabel} run={check.scheduled} daily />
      <RunLine label={copy.checkNow} run={check.manual} daily={false} />
      <SettingsActions running={running} buttons={buttonsOf(view.spend)} />
    </SettingsForm>
  );
}
