import { test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

import { gridRows } from "./grid-rows.ts";
import { emptyLibraryShifts, populatedLibraryShifts } from "./layout-shift-flow.ts";
import { emptyLibraryLayout } from "./masthead-flow.ts";
import { paneSteps } from "./pane-flow.ts";
import { readerSideColumn } from "./reader-side-flow.ts";
import { settingsSteps } from "./settings-steps.ts";
import { checkInitialLook } from "./stored-look.ts";
import { styleChoices } from "./style-choices.ts";

export async function screenSteps(page: Page, browser: Browser): Promise<void> {
  await test.step("List and Grid request the stored picture with Card images On and no picture with Off, and Grid Density sets the columns and gaps while card titles, footers and bottom edges align", () =>
    gridRows(page));
  await test.step("load legacy Look settings, change them by keyboard and reset their defaults", () =>
    styleChoices(page, browser));
  await paneSteps(page);
  await settingsSteps(page);
  await readerSideColumn(page);
  await test.step("at 390px on a slow connection with the cache off, the library with a refused Paste that shows its card, the Index, a Topic page, Settings and the Reader each settle with no layout shift above 0.001 later than 500 ms after a press", () =>
    populatedLibraryShifts(page, browser));
}

export async function emptyScreenSteps(page: Page, browser: Browser): Promise<void> {
  await test.step("initialize only stored choices, keep the Instance choice on conflict and replay an offline pick on reload", () =>
    checkInitialLook(page, browser));
  await test.step("choose Grid and List while the library is empty, and see the empty library and the empty Index, Highlights, Proposals and Log pages keep the wordmark, the last button and one content line", () =>
    emptyLibraryLayout(page));
  await test.step("empty List and Grid stay in place as counts arrive on Slow 4G", () =>
    emptyLibraryShifts(page, browser));
}
