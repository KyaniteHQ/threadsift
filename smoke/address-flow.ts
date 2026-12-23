import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { backToTheStart, entryOfAnOlderRelease } from "./address-history-flow.ts";
import { addressItems } from "./address-items.ts";
import { filtersInTheAddress } from "./filter-address-flow.ts";
import { lateWork } from "./late-work-flow.ts";
import { marksFlow } from "./marks-reader-flow.ts";
import { ownerKey } from "./owner-session.ts";
import { readerFlow } from "./reader-read-flow.ts";
import { atPhoneWidth } from "./screen-checks.ts";
import { savedShare, sharedLink } from "./share-flow.ts";

export async function addressFlow(page: Page) {
  const key = await ownerKey();
  const items = await addressItems(page);

  await atPhoneWidth(page, async () => {
    await test.step("open an Item from a search on Highlights, go on to its Related Item and press the back control: it leads to Highlights, Back and Forward reach the Items again, and a reload keeps the way back", () =>
      backToTheStart(page, items));
    await filtersInTheAddress(page);
    await test.step("the back control on a history entry of an older release leads to the Library and adds an entry", () =>
      entryOfAnOlderRelease(page, items));
    await test.step("a shared Item outside the listed page waits on its own history entry while its read fails, shows its card when the owner goes back to it, is gone after a reload, waits through a sign-in, and leaves no trace once the Item is deleted", () =>
      savedShare(page, items, key));
    await test.step("a shared link stays in the field through a reload and leaves its entry when the owner opens an Item", () =>
      sharedLink(page));
  });
  await readerFlow(page, items, key);
  await marksFlow(page);
  await lateWork(page, items, key);

  return { items, key };
}
