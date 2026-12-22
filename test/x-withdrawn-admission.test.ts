import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import type { Instance } from "./instance.ts";
import { inOrder, paste, until } from "./library-fixtures.ts";
import { beforeTaskInsert } from "./task-insert-race.ts";
import { TASK_PROVIDERS, holdsAny } from "./task-providers.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { SQLITE_FACT, reply, thread } from "./x-thread-fixtures.ts";

const RACES = [
  ["topic_overview", "1000000000000000811"],
  ["related_pick", "1000000000000000812"],
  ["disagreement_proposals", "1000000000000000813"],
] as const;

const REPLIED = "1000000000000000814";
const DROPPED = "1000000000000000815";
const DROPPED_WORDS = "zanzibar quokka marmalade ledger";

const digestFor = (status: string) => ({
  ...DIGEST,
  title: `Removed title ${status}`,
  summary: `Removed Summary ${status}`,
  keyPoints: [`Removed point ${status}`],
});

const textsOf = (status: string) => [`title ${status}`, `Summary ${status}`, `point ${status}`];

const quiet = (instance: Instance) =>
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

describe("an AI task whose inputs were read before the Daily check removed an Item's X post, and that would start after it", () => {
  TASK_PROVIDERS.forEach(([provider, started, chosen]) => {
    it(`is not started on ${provider}: no Topic overview, Related pick or weekly disagreement check is sent the removed title, Summary or Key points`, async (t) => {
      const instance = await started();

      t.after(() => instance.close());

      await inOrder(RACES, async ([, status]) => {
        const { id } = await xClient(instance).saved({
          url: `https://x.com/someone/status/${status}`,
          content: JSON.stringify(thread([], { id: status, text: "The post's own words." })),
          digest: { ...digestFor(status), keptComments: [] },
        });

        await instance.settledItem(id);
      });

      const other = await paste(instance, "kept", {
        title: "Kept SQLite backups",
        topic: DIGEST.topic,
        tags: DIGEST.tags,
      });

      const received = await chosen(instance, t);

      await inOrder(RACES, async ([kind, status]) => {
        await quiet(instance);

        const job = await openJobOfKind(instance, { kind, itemId: other });
        const sentBefore = received().length;

        assert.deepEqual(
          await beforeTaskInsert(t, instance, {
            write: () =>
              appliedUnderLease(instance, [{ id: status, action: "delete" }], Date.now()),
            run: () => executeClaimed(instance.core, job),
          }),
          { admitted: false },
          kind,
        );
        await quiet(instance);
        assert.equal(holdsAny(received().slice(sentBefore), textsOf(status)), false, kind);
      });
    });

    it(`is not started on ${provider}: no Digest is sent the words of a reply that the Daily check drops`, async (t) => {
      const instance = await started();

      t.after(() => instance.close());

      const { id } = await xClient(instance).saved({
        url: `https://x.com/someone/status/${REPLIED}`,
        content: JSON.stringify(
          thread([reply(BigInt(DROPPED), REPLIED, { text: `${DROPPED_WORDS}. ${SQLITE_FACT}` })], {
            id: REPLIED,
          }),
        ),
      });

      await instance.settledItem(id);

      const received = await chosen(instance, t);
      const raced = async (dropped: ReadonlyArray<string>) => {
        await quiet(instance);

        const job = await openJobOfKind(instance, { kind: "digest", itemId: id });
        const sentBefore = received().length;
        const { admitted } = await beforeTaskInsert(t, instance, {
          write: () =>
            appliedUnderLease(
              instance,
              dropped.map((gone) => ({ id: gone, action: "delete" })),
              Date.now(),
            ),
          run: () => executeClaimed(instance.core, job),
        });

        return [admitted, holdsAny(received().slice(sentBefore), [DROPPED_WORDS])];
      };

      assert.deepEqual(await raced([]), [true, true]);
      assert.deepEqual(await raced([DROPPED]), [false, false]);
      assert.equal(instance.database.rowCount("thread_comments", "id = ?", DROPPED), 0);
    });
  });
});
