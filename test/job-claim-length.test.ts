import assert from "node:assert/strict";

import { afterAll, beforeAll, it } from "vitest";
import { z } from "zod";

import { claimNextDue } from "../src/core/compose/jobs.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { Instance } from "./instance.ts";
import { storedItem } from "./reading-fixtures.ts";

let instance: Instance;

beforeAll(async () => {
  instance = await Instance.start();
});

afterAll(() => instance.close());

it.each([
  { kind: "fetch", address: "https://example.com/1", work: "2 minutes of reading", minutes: 4 },
  { kind: "digest", address: null, work: "a linked page and a model call", minutes: 14 },
  { kind: "related_pick", address: null, work: "a model call", minutes: 12 },
])(
  "a claimed $kind job is held for $work and 2 minutes more",
  async ({ kind, address, minutes }) => {
    const id = await storedItem(instance.core.db);

    instance.database.exec(
      "insert into jobs (kind, item_id, address, state, next_attempt_at, attempts, stale_requeues) values (?, ?, ?, 'queued', 0, 0, 0)",
      kind,
      id,
      address,
    );

    const before = Date.now();
    const job = await claimNextDue(instance.core);
    const after = Date.now();

    assert.ok(job?.kind === kind);

    const [row] = instance.database.rows(
      z.object({ claim_expires: z.number() }),
      "select claim_expires from jobs where id = ?",
      job.id,
    );
    const expires = row?.claim_expires ?? 0;

    assert.ok(expires >= before + minutes * MINUTE_MS && expires <= after + minutes * MINUTE_MS);
  },
);
