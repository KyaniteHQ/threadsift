import { SettingsResult } from "../kit/SettingsForm.tsx";
import { useXActions } from "./x-api-form.ts";
import type { XAction, XControls } from "./x-api-form.ts";
import { XCheckPanel } from "./XCheckPanel.tsx";
import { XLimitForm } from "./XLimitForm.tsx";
import { ReaderChoice } from "./XReaderChoice.tsx";
import { XTokenForm } from "./XTokenForm.tsx";

export function XForms(props: Readonly<Omit<XControls, "run" | "running">>) {
  const { view, patch, reload } = props;
  const { flow, run, running, pick } = useXActions(patch, reload);
  const controls = { ...props, run, running };
  const outcomeFor = (...actions: ReadonlyArray<XAction>) =>
    flow.kind === "done" && actions.includes(flow.action) ? flow.outcome : null;

  return (
    <>
      <ReaderChoice
        view={view}
        busy={running !== null}
        outcome={outcomeFor("reader")}
        pick={pick}
      />
      <XTokenForm {...controls} />
      <SettingsResult outcome={outcomeFor("save", "remove", "verify")} />
      <XLimitForm {...controls} />
      <SettingsResult outcome={outcomeFor("limits")} />
      <XCheckPanel {...controls} />
      <SettingsResult outcome={outcomeFor("check")} />
    </>
  );
}
