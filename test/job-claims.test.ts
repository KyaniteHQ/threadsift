import assert from "node:assert/strict";

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { HANDLERS } from "../src/core/compose/job-handlers.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { digestSupplied } from "../src/core/digest-state/supplied-digest.ts";
import { closeMatchingJobs } from "../src/core/jobs/job-close.ts";
import { claimsAbandoned, jobEngine } from "../src/core/jobs/job-engine.ts";
import { holding } from "../src/core/jobs/job-rows.ts";
import { guardHolds } from "../src/core/kernel/guards.ts";
import { items } from "../src/core/schema/schema.ts";
import { atClock } from "./clock-fixtures.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { stagedRestore } from "./restore-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";

const ADDRESS = "https://example.com/1";

const LATER = 9_000_000_000_000;

const ExpirySchema = z.object({ expires: z.number() });

const { claimDue, dueIds } = jobEngine(HANDLERS);

interface JobSeed {
  readonly kind?: "fetch" | "x_verify" | "digest" | "related_pick" | "proposals" | "restore";
  readonly item?: number;
  readonly due?: number;
  readonly expires?: number;
  readonly attempts?: number;
}

describe("a claim takes the next job that may run, and gives it to one runner", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(() => {
    stored = instanceDatabase();

    for (const id of [1, 2, 3, 4, 5]) {
      rows().exec(
        "insert into items (id, source, kind, normalized_url, original_url, saved_at) values (?1, 'other', 'link', ?2 || ?1, ?2 || ?1, 1)",
        id,
        ADDRESS,
      );
    }
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const rows = () => databaseOf(stored.file);

  const job = (
    id: number,
    { kind = "fetch", item = id, due = 1, expires, attempts = 0 }: JobSeed = {},
  ) => {
    const ofItem = kind !== "proposals" && kind !== "restore";

    rows().exec(
      "insert into jobs (id, kind, item_id, restore_id, address, state, attempts, next_attempt_at, claim_expires, stale_requeues) values (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)",
      id,
      kind,
      ofItem ? item : null,
      kind === "restore" ? 1 : null,
      kind === "fetch" || kind === "x_verify" ? ADDRESS : null,
      expires === undefined ? "queued" : "running",
      attempts,
      due,
      expires ?? null,
    );
  };

  const claimed = async () => (await claimDue(stored.db))?.id;

  const done = (id: number) => {
    rows().exec("update jobs set state = 'done', claim_expires = null where id = ?", id);
  };

  it("takes queued and abandoned jobs by the time they are due, and none that waits or runs", async () => {
    job(1, { due: 30 });
    job(2, { due: 10 });
    job(3, { due: 20, expires: 5 });
    job(4, { due: LATER });
    job(5, { due: 5, expires: LATER });

    assert.deepEqual(
      (await dueIds(stored.db, Date.now(), 2)).map(({ id }) => id),
      [2, 3],
    );
    assert.deepEqual([await claimed(), await claimed(), await claimed()], [2, 3, 1]);
    assert.equal(await claimed(), undefined);
  });

  it("holds a Digest back while its Item is fetched or checked, and a pick of Related Items while it has a Digest to come", async () => {
    job(1, { kind: "digest", item: 1, due: 1 });
    job(2, { kind: "fetch", item: 1, due: LATER });
    job(3, { kind: "digest", item: 2, due: 2 });
    job(4, { kind: "x_verify", item: 2, expires: LATER });
    job(5, { kind: "related_pick", item: 1, due: 3 });
    job(6, { kind: "digest", item: 3, due: 4 });

    assert.equal(await claimed(), 6);
    assert.equal(await claimed(), undefined);

    done(2);
    assert.equal(await claimDue(stored.db, 5), null);
    assert.equal(await claimed(), 1);
    assert.equal(await claimed(), undefined);

    done(1);
    assert.equal(await claimed(), 5);
  });

  it("runs only the Restore while a Restore holds the library", async () => {
    stagedRestore(rows());
    job(1, { due: 1 });
    job(2, { kind: "proposals", due: 2 });
    job(3, { kind: "restore", due: 3 });

    assert.equal(await claimDue(stored.db, 1), null);
    assert.equal(await claimed(), 3);
    assert.equal(await claimed(), undefined);
  });

  it("gives a job named by its id to the first who asks, and only once it is due", async () => {
    job(1);
    job(2, { due: LATER });

    assert.equal((await claimDue(stored.db, 1))?.id, 1);
    assert.equal(await claimDue(stored.db, 1), null);
    assert.equal(await claimDue(stored.db, 2), null);
  });

  it.each([
    { kind: "fetch", work: "2 minutes of reading", minutes: 4 },
    { kind: "digest", work: "a linked page and a model call", minutes: 14 },
    { kind: "related_pick", work: "a model call", minutes: 12 },
  ] as const)("holds a $kind job for $work and 2 minutes more", async ({ kind, minutes }) => {
    job(1, { kind });

    const before = Date.now();

    assert.equal((await claimDue(stored.db))?.kind, kind);

    const after = Date.now();
    const [{ expires } = { expires: 0 }] = rows().rows(
      ExpirySchema,
      "select claim_expires as expires from jobs",
    );

    assert.ok(expires >= before + minutes * MINUTE_MS && expires <= after + minutes * MINUTE_MS);
  });

  it("gives an abandoned job out again after its deadline, or at once after a restart, and counts the lost attempt", async () => {
    job(1);

    const asked = Date.now();
    const first = await claimDue(stored.db);
    const [{ expires } = { expires: 0 }] = rows().rows(
      ExpirySchema,
      "select claim_expires as expires from jobs",
    );

    assert.equal(first?.attempts, 0);
    assert.ok(expires >= asked + HANDLERS.fetch.deadlineMs);
    assert.equal(await claimed(), undefined);

    const second = await atClock(
      () => expires + 1,
      () => claimDue(stored.db),
    );

    assert.equal(second?.attempts, 1);

    await claimsAbandoned(stored.db);
    assert.equal((await claimDue(stored.db))?.attempts, 2);
  });

  it("starts the attempts of a Digest again when the text of its Item changed or a caller sent the Digest", async () => {
    job(1, { kind: "digest" });
    await claimDue(stored.db);

    const again = () => claimDue(stored.db, 1);
    const queued = () => {
      rows().exec("update jobs set state = 'queued', attempts = 2, claim_expires = null");
    };

    queued();
    assert.equal((await again())?.attempts, 2);
    queued();
    rows().exec("update items set generation = generation + 1 where id = 1");
    assert.equal((await again())?.attempts, 0);
    queued();
    await stored.db.batch(digestSupplied(stored.db, eq(items.id, 1), DIGEST));
    assert.equal((await again())?.attempts, 0);
    queued();
    assert.equal((await again())?.attempts, 2);
  });

  it("ends the hold of a run on its job when another change closed that job", async () => {
    job(1, { kind: "proposals" });

    const run = await claimDue(stored.db);

    assert.ok(run !== null);
    assert.equal(await guardHolds(stored.db, holding(run)), true);

    await stored.db.batch(closeMatchingJobs(stored.db, { kind: "proposals" }));
    assert.equal(await guardHolds(stored.db, holding(run)), false);
  });
});
