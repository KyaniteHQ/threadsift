import { SettingsResult } from "../kit/SettingsForm.tsx";
import { useXActions } from "./x-api-form.ts";
import type { XControls } from "./x-api-form.ts";
import { XCheckPanel } from "./XCheckPanel.tsx";
import { XLimitForm } from "./XLimitForm.tsx";
import { ReaderChoice } from "./XReaderChoice.tsx";
import { XTokenForm } from "./XTokenForm.tsx";

export function XForms(props: Readonly<Omit<XControls, "run" | "running">>) {
  const { view, patch, reload } = props;
  const { flow, run, running, pick } = useXActions(patch, reload);
  const controls = { ...props, run, running };

  return (
    <>
      <ReaderChoice view={view} busy={running !== null} pick={pick} />
      <SettingsResult
        outcome={flow.kind === "done" && flow.action === "reader" ? flow.outcome : null}
      />
      <XTokenForm {...controls} />
      <SettingsResult
        outcome={
          flow.kind === "done" &&
          flow.action !== "limits" &&
          flow.action !== "reader" &&
          flow.action !== "check"
            ? flow.outcome
            : null
        }
      />
      <XLimitForm {...controls} />
      <SettingsResult
        outcome={flow.kind === "done" && flow.action === "limits" ? flow.outcome : null}
      />
      <XCheckPanel {...controls} />
      <SettingsResult
        outcome={flow.kind === "done" && flow.action === "check" ? flow.outcome : null}
      />
    </>
  );
}
