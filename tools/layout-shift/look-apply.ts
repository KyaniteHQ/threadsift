import type { Page } from "@playwright/test";

import type { Settings } from "../../design/system/settings-table.ts";
import { knownLook, sharedKeys } from "../../src/core/contract/look-contract.ts";
import { withCleanup } from "../../src/core/kernel/failure-log.ts";
import { choiceAfter, choiceEntry } from "../../web/src/look/look-storage.ts";
import type { Tools } from "./presses.ts";

export const waitingLook = (settings: Settings) =>
  sharedKeys.map((key) => choiceEntry(choiceAfter([], key, knownLook({ [key]: settings[key] }))));

function watchApply(page: Page, attribute: string, value: string) {
  return page.locator(".app").evaluateHandle(
    (node, target) => {
      const entries: Array<{ at: number; score: number }> = [];
      let applied: number | null = null;
      let painted: number | null = null;
      const shifts = new PerformanceObserver((batch) => {
        for (const entry of batch
          .getEntries()
          .filter(
            (item): item is PerformanceEntry & { value: number } =>
              item.entryType === "layout-shift" && "value" in item,
          )) {
          entries.push({ at: entry.startTime, score: entry.value });
        }
      });
      shifts.observe({ type: "layout-shift" });
      const mutation = new MutationObserver(() => {
        if (node.getAttribute(target.attribute) !== target.value) return;
        applied = performance.now();
        mutation.disconnect();
        requestAnimationFrame(() => {
          window.setTimeout(() => {
            painted = performance.now();
          });
        });
      });
      mutation.observe(node, { attributes: true, attributeFilter: [target.attribute] });
      return () => {
        mutation.disconnect();
        shifts.disconnect();
        return { applied, painted, entries };
      };
    },
    { attribute, value },
  );
}

export async function measureStyleApply(
  page: Page,
  tools: Tools,
  value: string,
  pick: () => Promise<void>,
): Promise<void> {
  const app = page.locator(".app");
  const attribute = "data-style";
  if ((await app.getAttribute(attribute)) === value) {
    await pick();
    return;
  }

  const watch = await watchApply(page, attribute, value);

  const measured = async () => {
    await pick();
    await tools.settle();
    const result = await watch.evaluate((finish) => finish());
    const { applied, painted } = result;
    if (applied === null || painted === null) throw new Error(`Style ${value} did not apply`);
    const before = result.entries.filter(({ at }) => at < applied);
    const atApply = result.entries.filter(({ at }) => at >= applied && at <= painted);
    const later = result.entries.filter(({ at }) => at > painted);
    process.stdout.write(
      `${JSON.stringify({ value, width: page.viewportSize()?.width, applied, painted, before, atApply, later })}\n`,
    );
    if (later.length > 0) throw new Error(`Style ${value} shifted after its first paint`);
  };

  await withCleanup({ event: "style-watch-not-disposed", fields: {} }, measured, () =>
    watch.dispose(),
  );
}
