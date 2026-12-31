import {
  X_API_BATCH_ID_MICROS,
  X_API_POST_MICROS,
} from "../../../src/core/contract/x-api-contract.ts";
import type { XCheckRunView } from "../../../src/core/contract/x-api-contract.ts";
import { filled } from "../base/filled.ts";
import { useToday } from "../base/today.ts";
import { X_API_TEXT as copy, xAmount } from "../base/x-api-text.ts";
import { HelpTip } from "../kit/HelpTip.tsx";
import { SequencedAnnouncement } from "../kit/SequencedAnnouncement.tsx";
import { SETTING_NOTE, SETTING_PROBLEM } from "../kit/SettingParts.tsx";
import { SettingsActions, SettingsForm } from "../kit/SettingsForm.tsx";
import type { ActionButton } from "../kit/use-settings-action.ts";
import type { XAction, XControls } from "./x-api-form.ts";
import { runXCheck, X_API_SETTINGS } from "./x-api.ts";
import { CHECK_NAMES, checkLine } from "./x-check-line.ts";
import type { CheckTrigger } from "./x-check-line.ts";

function RunLine({ run, trigger }: Readonly<{ run: XCheckRunView; trigger: CheckTrigger }>) {
  const now = useToday();
  const line = checkLine(run, trigger, now);
  const ended = line !== null && run.state !== "running";

  return (
    <SequencedAnnouncement text={ended ? `${line.text} ${line.detail}` : ""} phase="check-ended">
      {() =>
        line === null ? null : (
          <div className="flex min-h-ctl-h items-center">
            <p className={run.state === "failed" ? SETTING_PROBLEM : SETTING_NOTE}>{line.text}</p>
            {line.detail === "" ? null : <HelpTip name={CHECK_NAMES[trigger]} text={line.detail} />}
          </div>
        )
      }
    </SequencedAnnouncement>
  );
}

function checkHint({ token, check }: XControls["view"]["spend"]): string | undefined {
  if (token !== "saved") return copy.checkNoToken;

  return check.manual.state === "running" ? copy.nowRunning : undefined;
}

function useCheckSubmit({
  view,
  patch,
  run,
  reload,
}: Readonly<Pick<XControls, "view" | "patch" | "run" | "reload">>) {
  return () => {
    void run(
      "check",
      async () => {
        const spend = await runXCheck();
        if (spend === "restoring") return { kind: "error", text: copy.checkRestoring };
        if (spend === "library-changed") {
          reload();
          return { kind: "error", text: copy.checkReplaced };
        }
        patch({ spend });

        return null;
      },
      checkHint(view.spend) ?? null,
    );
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

function buttonsOf(spend: XControls["view"]["spend"]) {
  const hint = checkHint(spend);

  return [
    {
      action: "check",
      label: copy.checkNow,
      busyLabel: copy.checkingNow,
      blocked: hint !== undefined,
      hint,
      tone: "outlined",
      tip: `${needText(spend.check)} ${ABOUT_CHECK}`,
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
      <RunLine run={check.scheduled} trigger="schedule" />
      <RunLine run={check.manual} trigger="manual" />
      <SettingsActions running={running} buttons={buttonsOf(view.spend)} />
    </SettingsForm>
  );
}
