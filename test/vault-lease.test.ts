import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { vaultSettings } from "../src/core/schema/vault-tables.ts";
import { dueVaultNotes, queueVaultNote } from "../src/core/vault-queue/vault-queue.ts";
import type { PendingVaultNote } from "../src/core/vault-queue/vault-queue.ts";
import {
  acknowledgeVault,
  claimVaultLease,
  currentVaultLease,
  fencedVaultAfter,
  finishVaultLease,
} from "../src/features/vault/core/vault-state.ts";
import type { VaultLease } from "../src/features/vault/core/vault-state.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";

const LEASE_MS = 60_000;
const PATH = "Threadsift/items/1/note-1.md";
const SUBJECT = { kind: "item", item: 1 } as const;
const NO_WAIT = { until: null, limited: false };

const FileSchema = z.object({ path: z.string(), sha: z.string() });

describe("a Vault sweep never marks as written what it did not write", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(async () => {
    stored = instanceDatabase();
    await stored.db.insert(vaultSettings).values({ id: 1, mode: "folder", folder: "/vault" });
    await libraryChanges();
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const rows = () => databaseOf(stored.file);
  const queued = () => rows().rowCount("mirror_notes");
  const files = () => rows().rows(FileSchema, "select path, sha from mirror_files");

  async function libraryChanges() {
    await queueVaultNote(stored.db, SUBJECT, sql`1`);
  }

  async function claimed(): Promise<VaultLease> {
    const lease = await claimVaultLease(stored.db, { started: Date.now(), deadlineMs: LEASE_MS });

    assert.ok(lease !== null, "the Vault lease is claimed");

    return lease;
  }

  const due = () => dueVaultNotes(stored.db, 10);

  const wrote = (lease: VaultLease, pending: ReadonlyArray<PendingVaultNote>, version: string) =>
    acknowledgeVault(stored.db, lease, {
      complete: pending,
      progress: pending.map(({ subject, sequence }) => ({
        path: PATH,
        subject,
        sequence,
        version,
      })),
      oversized: [],
      logMonthsChanged: false,
    });

  const leaseRunsOut = () => {
    rows().exec("update vault_settings set lease_until = 0");
  };

  it("takes a written note off the queue, and keeps one that changed during the write", async () => {
    const lease = await claimed();

    await wrote(lease, await due(), "first");
    assert.equal(queued(), 0);

    await libraryChanges();
    const pending = await due();

    await libraryChanges();
    await wrote(lease, pending, "second");
    assert.equal(queued(), 1);
  });

  it("queues the note again when the sweep lost its lease, and keeps the newer file and lease", async () => {
    const late = await claimed();
    const latePending = await due();

    leaseRunsOut();
    const next = await claimed();

    await libraryChanges();
    await wrote(next, await due(), "newer");
    await wrote(late, latePending, "older");
    await finishVaultLease(stored.db, late, NO_WAIT);

    assert.deepEqual(files(), [{ path: PATH, sha: "newer" }]);
    assert.equal(queued(), 1);
    assert.equal(await currentVaultLease(stored.db, late), false);
    assert.equal(await currentVaultLease(stored.db, next), true);
  });

  it("records nothing of a write to a folder that is no longer the saved one", async () => {
    const lease = await claimed();
    const pending = await due();

    rows().exec("update vault_settings set folder = '/another'");
    await wrote(lease, pending, "elsewhere");

    assert.deepEqual(files(), []);
    assert.equal(queued(), 1);
  });

  it("ends the lease with a write that starts a Restore, and leaves it when that write did nothing", async () => {
    const lease = await claimed();
    const marking = (id: number) =>
      fencedVaultAfter(stored.db, queueVaultNote(stored.db, { kind: "item", item: 2 }, sql`${id}`));

    await stored.db.batch(marking(0));
    assert.equal(await currentVaultLease(stored.db, lease), true);

    await stored.db.batch(marking(1));
    assert.equal(await currentVaultLease(stored.db, lease), false);
  });

  it("stops the running sweep and refuses a new one while a Restore holds the library", async () => {
    const lease = await claimed();

    rows().exec(
      "insert into restores (id, state, phase, bytes, parts, part_bytes, created_at, updated_at) values (1, 'running', 'tables', 1, 1, 1, 1, 1)",
    );
    assert.equal(await currentVaultLease(stored.db, lease), false);

    leaseRunsOut();
    assert.equal(
      await claimVaultLease(stored.db, { started: Date.now(), deadlineMs: LEASE_MS }),
      null,
    );

    rows().exec("update restores set state = 'cancelled', finished_at = 2");
    await claimed();
  });

  it("waits until the time that a failed sweep named", async () => {
    await finishVaultLease(stored.db, await claimed(), {
      until: Date.now() + LEASE_MS,
      limited: true,
    });

    assert.equal(
      await claimVaultLease(stored.db, { started: Date.now(), deadlineMs: LEASE_MS }),
      null,
    );
    rows().exec("update vault_settings set next_attempt_at = 0");
    assert.equal((await claimed()).rateFailures, 1);
  });

  it("waits longer after each limit in a row, also when the limit names a short wait", async () => {
    const waits: Array<number> = [];

    for (let limits = 0; limits < 4; limits += 1) {
      rows().exec("update vault_settings set next_attempt_at = 0");

      const lease = await claimed();
      const now = Date.now();

      await finishVaultLease(stored.db, lease, { until: now + 1000, limited: true });
      waits.push(
        Math.floor(
          (rows().count("select next_attempt_at as n from vault_settings") - now) / LEASE_MS,
        ),
      );
    }

    assert.deepEqual(waits, [1, 2, 4, 8]);
  });
});
