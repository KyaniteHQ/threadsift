import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import type { BotJobKind } from "./bot-task-fixtures.ts";
import type { Instance } from "./instance.ts";
import { inOrder, paste, until } from "./library-fixtures.ts";
import { beforeTaskInsert } from "./task-insert-race.ts";
import { TASK_PROVIDERS, holdsAny } from "./task-providers.ts";
import type { Received } from "./task-providers.ts";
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

interface Race {
  readonly kind: BotJobKind;
  readonly itemId: number;
  readonly gone: ReadonlyArray<string>;
  readonly words: ReadonlyArray<string>;
}

async function raced(
  t: TestContext,
  { instance, received }: Readonly<{ instance: Instance; received: Received }>,
  { kind, itemId, gone, words }: Race,
) {
  await quiet(instance);

  const job = await openJobOfKind(instance, { kind, itemId });
  const sentBefore = received().length;
  const { admitted } = await beforeTaskInsert(t, instance, {
    write: async () => {
      const applied = await appliedUnderLease(
        instance,
        gone.map((id) => ({ id, action: "delete" })),
        Date.now(),
      );

      assert.equal(applied.kind, "applied");
    },
    run: () => executeClaimed(instance.core, job),
  });

  await quiet(instance);
  return { admitted, sent: holdsAny(received().slice(sentBefore), words) };
}

const STARTED = { admitted: true, sent: true };
const REFUSED = { admitted: false, sent: false };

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
        const race = { kind, itemId: other, words: textsOf(status) };

        assert.deepEqual(await raced(t, { instance, received }, { ...race, gone: [] }), STARTED);
        assert.deepEqual(
          await raced(t, { instance, received }, { ...race, gone: [status] }),
          REFUSED,
        );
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
      const race = { kind: "digest", itemId: id, words: [DROPPED_WORDS] } as const;

      assert.deepEqual(await raced(t, { instance, received }, { ...race, gone: [] }), STARTED);
      assert.deepEqual(
        await raced(t, { instance, received }, { ...race, gone: [DROPPED] }),
        REFUSED,
      );
      assert.equal(instance.database.rowCount("thread_comments", "id = ?", DROPPED), 0);
    });
  });
});
