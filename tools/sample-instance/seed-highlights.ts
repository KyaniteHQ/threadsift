import { DEFAULTS } from "../../design/system/settings.ts";
import { HIGHLIGHT_LABEL } from "../../web/src/reader/reader-text.ts";
import type { Instance } from "./instance.ts";
import { HIGHLIGHTS } from "./library-articles.ts";
import { SCALE } from "./rig.ts";
import type { Rig } from "./rig.ts";
import type { Ids } from "./seed-types.ts";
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
      await sequence(HIGHLIGHTS, async ({ key, exact }) => {
        await page.goto(`${instance.base}/items/${String(ids[key])}`);
        await page.getByText(exact.slice(0, 20)).first().waitFor();
        await settled();
        await page.evaluate((text) => {
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

          for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const at = (node.textContent ?? "").indexOf(text);

            if (at >= 0) {
              const range = document.createRange();

              range.setStart(node, at);
              range.setEnd(node, at + text.length);
              getSelection()?.removeAllRanges();
              getSelection()?.addRange(range);
              document.dispatchEvent(new Event("selectionchange"));
              node.parentElement?.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

              return;
            }
          }
        }, exact);
        await page
          .getByRole("button", { name: HIGHLIGHT_LABEL, exact: true })
          .evaluate((button) => {
            button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          });
        await page.getByRole("button", { name: "Remove" }).first().waitFor({ state: "attached" });
      });
    },
  );
}
