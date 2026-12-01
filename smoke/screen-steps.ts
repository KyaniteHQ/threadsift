import type { Page } from "@playwright/test";

import { paneSteps } from "./pane-flow.ts";
import { readerSideColumn } from "./reader-side-flow.ts";
import { settingsSteps } from "./settings-steps.ts";

export async function screenSteps(page: Page): Promise<void> {
  await paneSteps(page);
  await settingsSteps(page);
  await readerSideColumn(page);
}
