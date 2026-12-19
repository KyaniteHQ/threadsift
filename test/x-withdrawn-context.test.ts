import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { botInstance, openJobOf, sentTask, taskRow } from "./bot-kinds-fixtures.ts";
import { paste } from "./library-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { thread } from "./x-thread-fixtures.ts";

const STATUS = "1000000000000000802";
const KEPT_TITLE = "Kept SQLite backups";

const ContextSchema = z.array(
  z.object({
    id: z.number(),
    members: z.string(),
    items: z.array(z.object({ id: z.number(), digest: z.number() })),
  }),
);

const holdsDigest = (context: string) =>
  [DIGEST.title, ...DIGEST.summary.split("\n")].some((text) => context.includes(text));

describe("the stored context of a weekly disagreement check that the Grok Bot runs", () => {
  it("holds no title and no Summary of an Item, and the Daily check takes them out of a context that was stored with them when it removes the Item's X post", async (t) => {
    const instance = await botInstance();

    t.after(() => instance.close());

    const { id: itemId } = await xClient(instance).saved({
      url: `https://x.com/someone/status/${STATUS}`,
      content: JSON.stringify(thread([], { id: STATUS, text: "The post's own words." })),
      digest: { ...DIGEST, keptComments: [] },
    });

    await instance.settledItem(itemId);

    const other = await paste(instance, "kept", { title: KEPT_TITLE, topic: DIGEST.topic });
    const sent = await sentTask(
      instance,
      await openJobOf(instance, { kind: "disagreement_proposals", itemId: other }),
    );
    const topics = ContextSchema.parse(JSON.parse(sent.context));
    const withText = (blanked: number | null) =>
      topics.map((topic) => ({
        ...topic,
        name: DIGEST.topic,
        items: topic.items.map((item) =>
          item.id === blanked
            ? item
            : {
                ...item,
                title: item.id === itemId ? DIGEST.title : KEPT_TITLE,
                summary: DIGEST.summary,
              },
        ),
      }));

    assert.deepEqual(
      [holdsDigest(sent.context), topics.flatMap(({ items }) => items.map(({ id }) => id))],
      [false, [other, itemId]],
    );
    instance.database.exec(
      "update ai_tasks set context = ? where id = ?",
      JSON.stringify(withText(null)),
      sent.id,
    );
    await appliedUnderLease(instance, [{ id: STATUS, action: "delete" }], Date.now());

    assert.deepEqual(JSON.parse(taskRow(instance, sent.id).context ?? ""), withText(itemId));
  });
});
