import { DEFAULTS } from "../../design/system/settings.ts";
import { HIGHLIGHT_BOX } from "../../web/src/reader/reader-text.ts";
import type { Instance } from "./instance.ts";
import { HIGHLIGHTS } from "./library-articles.ts";
import { SCALE } from "./rig.ts";
import type { Rig } from "./rig.ts";
import type { Ids } from "./seed-types.ts";
import { selectText } from "./select-text.ts";
import { sequence } from "./sequence.ts";
import { onSignedInPage } from "./signed-in-page.ts";

export async function keepHighlights(
  rig: Readonly<Rig>,
  instance: Readonly<Instance>,
  ids: Ids,
): Promise<void> {
  await onSignedInPage(
    rig,
    instance,
    { width: 1280, height: 800, scale: SCALE },
    DEFAULTS,
    async ({ page, settled }) => {
      await sequence(HIGHLIGHTS, async ({ key, exact, note }) => {
        await page.goto(`${instance.base}/items/${String(ids[key])}`);
        await page.getByText(exact.slice(0, 20)).first().waitFor();
        await settled();
        await selectText(page, exact);
        await page
          .getByRole("button", { name: HIGHLIGHT_BOX.keep, exact: true })
          .evaluate((button) => {
            button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          });

        const mark = page.locator("mark", { hasText: exact.slice(0, 20) }).first();

        await mark.waitFor();
        if (note === undefined) return;
        await mark.click();
        await page.getByRole("button", { name: HIGHLIGHT_BOX.addNote, exact: true }).click();
        await page.getByRole("textbox", { name: HIGHLIGHT_BOX.noteLabel }).fill(note);
        await page.getByRole("button", { name: HIGHLIGHT_BOX.saveNote, exact: true }).click();
        await page.locator("[data-entry]", { hasText: note }).waitFor();
      });
    },
  );
}
