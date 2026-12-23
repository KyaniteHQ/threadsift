import { MESSAGES } from "./messages.ts";
import { reloadPage } from "./module-unavailable.ts";
import { OTHER_VERSION } from "./reading-text.ts";

export function showOtherVersion(): void {
  const { text, reload } = OTHER_VERSION;

  MESSAGES.show("version", { text, action: { label: reload, run: reloadPage } });
}
