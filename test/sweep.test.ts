import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { sweep } from "../src/core/compose/sweep.ts";
import { temporaryPrefix } from "../src/core/contract/file-keys.ts";
import { claims, holdClaim } from "./claim-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import { Instance } from "./instance.ts";
import { storedItem } from "./reading-fixtures.ts";
import { holdLibrary } from "./restore-fixtures.ts";

const NOW = 1_800_000_000_000;
const FAR = 9_000_000_000_000;
const SPACING_MS = 30_000;
const LOST_JOBS = 101;

describe("the sweep that runs beside the queue", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start();
  });

  afterEach(() => instance.close());

  const sentTo = () => vi.spyOn(instance.core.jobs, "enqueue").mockResolvedValue().mock.calls;

  it("runs again 30 seconds after the last one and not before", async () => {
    const swept = async (at: number) => {
      await atClock(
        () => at,
        () => instance.tick(),
      );

      return claims(instance, "sweep")[0]?.last_run_at;
    };

    holdClaim(instance, "sweep", NOW);
    assert.equal(await swept(NOW + SPACING_MS - 1), NOW);
    assert.equal(await swept(NOW + SPACING_MS), NOW + SPACING_MS);
  });

  it("sends 100 lost jobs to the queue at once", async () => {
    instance.database.script(
      Array.from({ length: LOST_JOBS }, (_, at) => {
        const id = String(at + 1);

        return `insert into items (id, source, kind, normalized_url, original_url, saved_at) values (${id}, 'other', 'link', 'https://example.com/${id}', 'https://example.com/${id}', 1);
          insert into jobs (id, kind, item_id, address, state, next_attempt_at, attempts, stale_requeues) values (${id}, 'fetch', ${id}, 'https://example.com/${id}', 'queued', ${String(FAR)}, 0, 0);`;
      }).join("\n"),
    );

    const sent = sentTo();

    instance.database.exec("update jobs set next_attempt_at = id");
    await sweep(instance.core);
    assert.deepEqual(sent, [[Array.from({ length: LOST_JOBS - 1 }, (_, at) => at + 1), 0]]);
  });

  it("sends the lost job of a Restore again while that Restore holds the library", async () => {
    holdLibrary(instance, "running", null);

    const sent = sentTo();

    instance.database.exec(
      "insert into jobs (id, kind, restore_id, state, next_attempt_at, attempts, stale_requeues) values (7, 'restore', 1, 'queued', 0, 0, 0)",
    );
    await sweep(instance.core);
    assert.deepEqual(sent, [[[7], 0]]);
  });

  it("keeps every file of a running fetch that no Item names yet, whichever of its runs wrote it", async () => {
    const id = await storedItem(instance.core.db);
    const { files } = instance.core;
    const folder = `items/${String(id)}/`;
    const own = [
      `${folder}${temporaryPrefix("a".repeat(24))}img-5-2-1.png`,
      `${folder}img-5-1-0.png`,
      `${folder}img-5-2-0.png`,
      `${folder}post-5-0.md`,
      `${folder}post-5-2.md`,
    ];
    const stray = [`${folder}img-50-2-0.png`, `${folder}post-4-2.md`];

    instance.database.exec(
      "insert into jobs (id, kind, item_id, address, state, attempts, next_attempt_at, claim_expires, stale_requeues) values (5, 'fetch', ?, 'https://example.com/5', 'running', 2, 0, ?, 0)",
      id,
      FAR,
    );
    await Promise.all([...own, ...stray].map((key) => files.put(key, new Uint8Array(1))));
    await sweep(instance.core);
    assert.deepEqual((await files.list(folder, null, 10)).keys, own);

    instance.database.exec("update jobs set state = 'done', claim_expires = null");
    await sweep(instance.core);
    assert.deepEqual((await files.list(folder, null, 10)).keys, []);
  });

  it("runs its other steps when one fails, and then reports the failure", async () => {
    const id = await storedItem(instance.core.db);
    const { files } = instance.core;
    const folder = `items/${String(id)}/`;

    await files.put(`${folder}post-4-2.md`, new Uint8Array(1));
    instance.database.script(`
      insert into settings (id, provider) values (1, 'grok-bot');
      create trigger refused before insert on jobs begin select raise(abort, 'no Digest job'); end;
    `);
    await assert.rejects(sweep(instance.core), /no Digest job/u);
    assert.deepEqual((await files.list(folder, null, 10)).keys, []);
  });
});
