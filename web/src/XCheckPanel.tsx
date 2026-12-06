import { useEffect } from "react";

import { X_API_POST_MICROS } from "../../src/core/contract/x-api-contract.ts";
import { filled } from "./filled.ts";
import { SettingsForm } from "./SettingsForm.tsx";
import { SwapButton } from "./SwapButton.tsx";
import type { XControls } from "./x-api-form.ts";
import { CHECK_REASONS, X_API_TEXT as copy, xAmount } from "./x-api-text.ts";
import { runXCheck, X_API_SETTINGS } from "./x-api.ts";

const POLL_MS = 15_000;
const HINT_ID = "x-check-hint";

const whenText = (at: number | null) =>
  at === null ? "" : `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;

function stateText({ check }: Readonly<XControls["view"]["spend"]>): string {
  switch (check.state) {
    case "never":
      return copy.checkNever;
    case "running":
      return copy.checkRunning;
    case "done":
      return filled(copy.checkDone, {
        when: whenText(check.endedAt),
        ids: String(check.ids),
        removed: String(check.removed),
        refreshed: String(check.refreshed),
      });
    case "failed":
      return filled(copy.checkFailed, {
        when: whenText(check.endedAt),
        reason: check.reason === null ? "" : CHECK_REASONS[check.reason],
      });
    default: {
      const exhaustive: never = check.state;

      return exhaustive;
    }
  }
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
  const { spend } = view;
  const checking = spend.check.state === "running";
  const noToken = spend.token !== "saved";
  usePolling(checking, reload);
  const submit = useCheckSubmit(props);

  return (
    <SettingsForm
      noValidate
      action={`${X_API_SETTINGS}/check`}
      busy={running !== null}
      submit={submit}
    >
      <p className="fld-help">{filled(copy.checkHelp, { price: xAmount(X_API_POST_MICROS) })}</p>
      <p className="fld-help">
        {filled(copy.checkNeed, {
          posts: String(spend.check.storedPosts),
          need: xAmount(spend.check.needMicros),
        })}
      </p>
      <output className="fld-help">{stateText(spend)}</output>
      <div className="ai-actions">
        <SwapButton
          label={copy.checkNow}
          busyLabel={copy.checkingNow}
          busy={running === "check"}
          blocked={running !== null || noToken}
          describedBy={noToken ? HINT_ID : undefined}
        />
      </div>
      {noToken ? (
        <p className="fld-help" id={HINT_ID}>
          {copy.checkNoToken}
        </p>
      ) : null}
    </SettingsForm>
  );
}
