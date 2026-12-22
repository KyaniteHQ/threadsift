import type { Instance } from "./instance.ts";
import { paste, saveHeldProvider, until } from "./library-fixtures.ts";
import { seedPair } from "./related-fixtures.ts";
import { pickJobs } from "./related-pick-tasks.ts";
import { makeToken } from "./token-budget-fixtures.ts";
import { contentOf } from "./x-intake-bodies.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { allJudged, storedForVerification, valueOf } from "./x-verify-job-fixtures.ts";
import { WITHDRAWN_DIGEST } from "./x-withdraw-fixtures.ts";

export { firstPickTask, pickJobs, pickTasks } from "./related-pick-tasks.ts";

export async function xItemWithOpenPick({
  instance,
  statusId,
  held,
}: Readonly<{
  instance: Instance;
  statusId: string;
  held: AsyncDisposableStack;
}>): Promise<number> {
  const itemId = insertedXItem(instance, statusId);
  const value = valueOf(statusId);

  await storedForVerification(instance, itemId, statusId, value, {
    judged: allJudged(value),
    digest: JSON.stringify(WITHDRAWN_DIGEST),
  });
  await until(
    `Item ${String(itemId)} has a Digest`,
    () => instance.detail(itemId),
    ({ digestTitle }) => digestTitle !== null,
  );

  const related = await paste(instance, "related", {
    title: "Related one",
    topic: WITHDRAWN_DIGEST.topic,
  });

  seedPair(instance, itemId, related, 0, "Seeded reason");
  await saveHeldProvider({ instance, held });
  await instance.send("POST", "/api/items", {
    url: "https://example.com/related/related",
    page: { markdown: "A new text of the related Item. ".repeat(30), title: "A page" },
    digest: {
      title: "Related one, revised",
      topic: WITHDRAWN_DIGEST.topic,
      tags: [],
      summary: "A changed summary.",
      keyPoints: ["One"],
      keptComments: [],
    },
  });
  await until(
    `a pick job is open on Item ${String(itemId)}`,
    () => pickJobs(instance, itemId),
    (jobs) => jobs.some(({ state }) => state !== "done"),
  );

  return itemId;
}

export async function withdrawnThenPastedWithoutDelete(instance: Instance, statusId: string) {
  await appliedUnderLease(instance, [{ id: statusId, action: "delete" }], Date.now());

  const token = await makeToken(instance, null, "add only", ["read", "add"]);

  return instance.sendWithToken(token.value, "POST", "/api/items", {
    url: xAddressOf(statusId),
    content: contentOf(statusId),
  });
}
