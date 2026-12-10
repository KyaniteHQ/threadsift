import { useEffect } from "react";

import {
  X_API_BATCH_ID_MICROS,
  X_API_POST_MICROS,
} from "../../src/core/contract/x-api-contract.ts";
import type { XCheckRunView } from "../../src/core/contract/x-api-contract.ts";
import { filled } from "./filled.ts";
import { SequencedAnnouncement } from "./SequencedAnnouncement.tsx";
import { SettingsForm } from "./SettingsForm.tsx";
import { SwapButton } from "./SwapButton.tsx";
import type { XControls } from "./x-api-form.ts";
import { CHECK_REASONS, X_API_TEXT as copy, xAmount } from "./x-api-text.ts";
import { runXCheck, X_API_SETTINGS } from "./x-api.ts";

const POLL_MS = 15_000;
const HINT_ID = "x-check-hint";

const whenText = (at: number | null) =>
  at === null ? "" : `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;

const SLICE_TEXT = { all: "", old: copy.partOld, recent: copy.partRecent } as const;

function outcomeText(run: Readonly<XCheckRunView>, daily: boolean): string {
  switch (run.state) {
    case "never":
      return copy.stateNever;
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
  const line = `${label}: ${runText(run, daily)}`;

  return (
    <SequencedAnnouncement text={run.state === "running" ? "" : line} phase="check-ended">
      {() => <p className="fld-help">{line}</p>}
    </SequencedAnnouncement>
  );
}

function usePolling(active: boolean, reload: XControls["reload"]) {
  useEffect(() => {
    const timer = active ? window.setInterval(reload, POLL_MS) : null;

    return () => {
      if (timer !== null) window.clearInterval(timer);
    };
  }, [active, reload]);
}

function useCheckSubmit({ patch, run }: Readonly<Pick<XControls, "patch" | "run">>) {
  return () => {
    void run("check", async () => {
      patch({ spend: await runXCheck() });

      return null;
    });
  };
}

export function XCheckPanel(props: Readonly<XControls>) {
  const { view, running, reload } = props;
  const { check } = view.spend;
  const checking = check.manual.state === "running";
  const noToken = view.spend.token !== "saved";
  usePolling(checking || check.scheduled.state === "running", reload);
  const submit = useCheckSubmit(props);
  const hint = noToken ? copy.checkNoToken : checking ? copy.nowRunning : null;

  return (
    <SettingsForm
      noValidate
      action={`${X_API_SETTINGS}/check`}
      busy={running !== null}
      submit={submit}
    >
      <p className="fld-help">
        {filled(copy.checkHelp, {
          price: xAmount(X_API_POST_MICROS),
          batchPrice: xAmount(X_API_BATCH_ID_MICROS),
        })}
      </p>
      <p className="fld-help">
        {filled(copy.checkNeed, {
          posts: String(check.storedPosts),
          batchNeed: xAmount(check.batchNeedMicros),
          need: xAmount(check.needMicros),
        })}
      </p>
      <RunLine label={copy.dailyLabel} run={check.scheduled} daily />
      <RunLine label={copy.checkNow} run={check.manual} daily={false} />
      <div className="ai-actions">
        <SwapButton
          label={copy.checkNow}
          busyLabel={copy.checkingNow}
          busy={running === "check"}
          blocked={running !== null || hint !== null}
          describedBy={hint === null ? undefined : HINT_ID}
        />
      </div>
      {hint === null ? null : (
        <p className="fld-help" id={HINT_ID}>
          {hint}
        </p>
      )}
    </SettingsForm>
  );
}
