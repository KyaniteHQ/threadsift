import type { XSettingsView } from "../../src/core/contract/x-settings-contract.ts";
import { DescriptionRow } from "./DescriptionRow.tsx";
import { BOT_STATES, X_TEXT } from "./x-text.ts";

export function States({ view }: Readonly<{ view: XSettingsView }>) {
  return (
    <dl className="st-states">
      <DescriptionRow name={X_TEXT.botLabel} value={BOT_STATES[view.bot]} />
    </dl>
  );
}
