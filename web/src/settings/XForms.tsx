import { X_API_USAGE_READ_MICROS } from "../../../src/core/contract/x-api-contract.ts";
import { filled } from "../base/filled.ts";
import { X_API_TEXT as copy, xAmount } from "../base/x-api-text.ts";
import { Part } from "../kit/SettingParts.tsx";
import { SettingsResult } from "../kit/SettingsForm.tsx";
import { useXActions } from "./x-api-form.ts";
import type { XAction, XControls } from "./x-api-form.ts";
import { ABOUT_CHECK, XCheckPanel } from "./XCheckPanel.tsx";
import { XLimitForm } from "./XLimitForm.tsx";
import { ReaderChoice } from "./XReaderChoice.tsx";
import { XTokenForm } from "./XTokenForm.tsx";

const VERIFY_HELP = filled(copy.verifyCost, { cost: xAmount(X_API_USAGE_READ_MICROS) });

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
      <Part name={copy.tokenPart} help={VERIFY_HELP}>
        <XTokenForm {...controls} />
        <SettingsResult outcome={outcomeFor("save", "remove", "verify")} />
      </Part>
      <Part name={copy.limitPart}>
        <XLimitForm {...controls} />
        <SettingsResult outcome={outcomeFor("limits")} />
      </Part>
      <Part name={copy.checkPart} help={ABOUT_CHECK}>
        <XCheckPanel {...controls} />
        <SettingsResult outcome={outcomeFor("check")} />
      </Part>
    </>
  );
}
