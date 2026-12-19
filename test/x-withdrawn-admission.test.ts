import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { botInstance, openJobOfKind, selectGrokBot } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { inOrder, paste, saveProvider, until } from "./library-fixtures.ts";
import { beforeTaskInsert } from "./task-insert-race.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { thread } from "./x-thread-fixtures.ts";

const RACES = [
  ["topic_overview", "1000000000000000811"],
  ["related_pick", "1000000000000000812"],
  ["disagreement_proposals", "1000000000000000813"],
] as const;

const SENT_TEXT = [DIGEST.title, ...DIGEST.summary.split("\n"), ...DIGEST.keyPoints];

const HOLDS_SENT_TEXT = SENT_TEXT.map(() => "instr(inputs, ?) > 0").join(" or ");

async function unsetInstance(): Promise<Instance> {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  await instance.setUp();

  return instance;
}

const PROVIDERS = [
  ["a model Provider", unsetInstance, saveProvider],
  ["the Grok Bot", botInstance, selectGrokBot],
] as const;

describe("an AI task whose inputs were read before the Daily check removed an Item's X post, and that would start after it", () => {
  PROVIDERS.forEach(([provider, started, chosen]) => {
    it(`is not started on ${provider}: no Topic overview, Related pick or weekly disagreement check stores the removed title, Summary or Key points`, async (t) => {
      const instance = await started();

      t.after(() => instance.close());

      const quiet = () =>
        until(
          "no job runs or is due",
          () =>
            instance.database.rowCount(
              "jobs",
              "state = 'running' or (state = 'queued' and next_attempt_at <= ?)",
              Date.now(),
            ),
          (open) => open === 0,
        );

      await inOrder(RACES, async ([, status]) => {
        const { id } = await xClient(instance).saved({
          url: `https://x.com/someone/status/${status}`,
          content: JSON.stringify(thread([], { id: status, text: "The post's own words." })),
          digest: { ...DIGEST, keptComments: [] },
        });

        await instance.settledItem(id);
      });

      const other = await paste(instance, "kept", {
        title: "Kept SQLite backups",
        topic: DIGEST.topic,
        tags: DIGEST.tags,
      });

      await chosen(instance);

      await inOrder(RACES, async ([kind, status]) => {
        await quiet();

        const job = await openJobOfKind(instance, { kind, itemId: other });

        await beforeTaskInsert(t, instance, {
          write: () => appliedUnderLease(instance, [{ id: status, action: "delete" }], Date.now()),
          run: () => executeClaimed(instance.core, job),
        });
      });
      await quiet();

      assert.deepEqual(
        RACES.map(([kind]) => [
          kind,
          instance.database.rowCount(
            "ai_tasks",
            `kind = ? and (${HOLDS_SENT_TEXT})`,
            kind,
            ...SENT_TEXT,
          ),
        ]),
        RACES.map(([kind]) => [kind, 0]),
      );
    });
  });
});
