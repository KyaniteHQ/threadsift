import { test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

import { addressFlow } from "./address-flow.ts";
import { deleteFlow } from "./delete-flow.ts";
import { emptyLibraryShifts, populatedLibraryShifts } from "./layout-shift-flow.ts";
import { emptyLibrary } from "./masthead-flow.ts";
import { readerSideColumn } from "./reader-side-flow.ts";
import { settingsSteps } from "./settings-steps.ts";
import { shelfFlow } from "./shelf-flow.ts";
import { checkInitialLook } from "./stored-look.ts";
import { styleChoices } from "./style-choices.ts";

export async function addressSteps(page: Page): Promise<void> {
  const address = await addressFlow(page);

  await shelfFlow(page, address.items);
  await deleteFlow(page, address);
}

export async function screenSteps(page: Page, browser: Browser): Promise<void> {
  await test.step("load legacy Look settings, change them by keyboard and reset their defaults", () =>
    styleChoices(page, browser));
  await settingsSteps(page);
  await readerSideColumn(page);
  await test.step("at 390px on a slow connection with the cache off, the library with a refused Paste that shows its card, the Index, a Topic page, Settings and the Reader each settle with no layout shift above 0.001 later than 500 ms after a press", () =>
    populatedLibraryShifts(page, browser));
}

export async function emptyScreenSteps(page: Page, browser: Browser): Promise<void> {
  await test.step("initialize only stored choices, keep the Instance choice on conflict and replay an offline pick on reload", () =>
    checkInitialLook(page, browser));
  await test.step("the empty library and the empty Index, Highlights, Proposals and Log pages keep the wordmark, the last button and one content line", () =>
    emptyLibrary(page));
  await test.step("the empty library stays in place as counts arrive on Slow 4G", () =>
    emptyLibraryShifts(page, browser));
}
