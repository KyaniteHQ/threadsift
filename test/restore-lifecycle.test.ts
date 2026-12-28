import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { RESTORE_PARTS_KEEP_MS, entering } from "../src/core/contract/restore-contract.ts";
import { rowById } from "../src/core/kernel/database.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { guardHolds } from "../src/core/kernel/guards.ts";
import { restoreRuns } from "../src/core/schema/schema.ts";
import type { RestoreRow } from "../src/core/schema/schema.ts";
import { cancelRestore } from "../src/features/backup/core/restore-cancel.ts";
import {
  abandonedUploadsCancelled,
  attemptsExhausted,
  restoreEnded,
  restoreResumed,
  restoreStarted,
  startRefused,
  undoStarted,
  unresumablePartsReleased,
  unwrittenCancelled,
  uploadCancelled,
} from "../src/features/backup/core/restore-lifecycle.ts";
import { resumeRestore, startRestore } from "../src/features/backup/core/restore-start.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { settledRestore, stagedRestore, startedRestore } from "./restore-fixtures.ts";

type State = RestoreRow["state"];

const STATES = [
  "uploading",
  "running",
  "paused",
  "cancelling",
  "cancel-failed",
  "failed",
  "done",
  "cancelled",
] as const satisfies ReadonlyArray<State>;

const STOPPABLE = ["running", "paused", "failed", "cancel-failed"] as const;

const STAGED_AT = 1;

const COPYING = { phase: "tables", cursor: '{"staged":1}' } as const;

const UNDOING = { cursor: '{"units":4}' } as const;

let instance: Instance;

interface Staging {
  readonly id?: number;
  readonly wrote?: boolean;
  readonly touchedAt?: number;
}

function stage(state: State, { id = 1, wrote = false, touchedAt = STAGED_AT }: Staging = {}): void {
  stagedRestore(instance.database, {
    id,
    state,
    wrote,
    touchedAt,
    failure: state === "failed" ? "format" : null,
    ...(state === "cancelling" || state === "cancel-failed" ? UNDOING : COPYING),
  });
}

async function stored(id = 1): Promise<RestoreRow> {
  const run = await rowById(instance.core.db, restoreRuns, id);

  assert.ok(run !== null);

  return run;
}

interface Move {
  readonly event: string;
  readonly from: ReadonlyArray<State>;
  readonly wrote?: boolean;
  readonly send: (db: Database, run: Readonly<RestoreRow>) => BatchItem<"sqlite">;
  readonly after: Partial<RestoreRow>;
}

const READY = sql`1`;

const MOVES: ReadonlyArray<Move> = [
  {
    event: "start",
    from: ["uploading"],
    send: (db, run) => restoreStarted(db, run, READY).write,
    after: { state: "running", ...entering("check") },
  },
  {
    event: "a refused start",
    from: ["uploading"],
    send: (db, run) => startRefused(db, run, "too-many-entries"),
    after: { state: "failed", failure: "too-many-entries", partsReleased: true },
  },
  {
    event: "cancel of an upload",
    from: ["uploading"],
    send: (db, run) => uploadCancelled(db, run),
    after: { state: "cancelled" },
  },
  {
    event: "a day without a part",
    from: ["uploading"],
    send: (db) => abandonedUploadsCancelled(db),
    after: { state: "cancelled" },
  },
  {
    event: "resume",
    from: ["paused"],
    send: (db, { id }) => restoreResumed(db, id).write,
    after: { state: "running" },
  },
  {
    event: "used up attempts while copying",
    from: ["running"],
    send: (db, { id }) => attemptsExhausted(db, id)[0],
    after: { state: "paused" },
  },
  {
    event: "used up attempts while undoing",
    from: ["cancelling"],
    send: (db, { id }) => attemptsExhausted(db, id)[1],
    after: { state: "cancel-failed" },
  },
  {
    event: "finish",
    from: ["running"],
    send: (db, run) => restoreEnded(db, run, { move: "finish" }),
    after: { state: "done" },
  },
  {
    event: "a refused zip",
    from: ["running"],
    send: (db, run) => restoreEnded(db, run, { move: "refuse", failure: "crc" }),
    after: { state: "failed", failure: "crc" },
  },
  {
    event: "the end of the undo",
    from: ["cancelling"],
    send: (db, run) => restoreEnded(db, run, { move: "undone" }),
    after: { state: "cancelled" },
  },
  {
    event: "cancel before the first record",
    from: STOPPABLE,
    send: (db, { id }) => unwrittenCancelled(db, id).write,
    after: { state: "cancelled", failure: null },
  },
  {
    event: "cancel after the first record",
    from: STOPPABLE,
    wrote: true,
    send: (db, { id }) => undoStarted(db, id).write,
    after: { state: "cancelling", failure: null, ...entering("undoing") },
  },
];

async function assertMoved(
  before: Readonly<RestoreRow>,
  after: Partial<RestoreRow>,
  since: number,
) {
  const run = await stored(before.id);

  assert.ok(run.updatedAt >= since);
  assert.deepEqual(run, {
    ...before,
    ...after,
    updatedAt: run.updatedAt,
  });
}

beforeAll(async () => {
  instance = await Instance.start();
  await instance.setUp();
});

afterAll(() => instance.close());

beforeEach(() => {
  const { database } = instance;

  database.exec("delete from jobs where kind = 'restore'");
  database.exec("delete from restore_changes");
  database.exec("delete from restores");
  database.exec("delete from scheduled_runs where task = 'sweep'");
});

const CASES = MOVES.flatMap((move) =>
  STATES.map((state) => ({
    ...move,
    state,
    does: move.from.includes(state) ? "moves" : "leaves",
  })),
);

describe("a Restore moves only from the states its event names", () => {
  it.each(CASES)("$event $does a Restore that is $state", async (move) => {
    stage(move.state, { wrote: move.wrote ?? false });

    const before = await stored();
    const since = Date.now();

    await instance.core.db.batch([move.send(instance.core.db, before)]);

    if (move.does === "moves") await assertMoved(before, move.after, since);
    else assert.deepEqual(await stored(), before);
  });
});

const CHANGES = STATES.flatMap((from) =>
  STATES.flatMap((to) => {
    if (to === from) return [];

    const known = MOVES.some((move) => move.from.includes(from) && move.after.state === to);

    return [{ from, to, does: known ? "saves" : "refuses" }];
  }),
);

const REFUSED_BY_DATABASE = /A Restore cannot change this way/u;

function phaseIn(state: State, phase: RestoreRow["phase"]): RestoreRow["phase"] {
  if (state === "cancelling" || state === "cancel-failed") return "undoing";
  if (state === "running" && phase === "upload") return "check";

  return phase === "undoing" ? "tables" : phase;
}

describe("the database takes no change of a Restore that no event makes", () => {
  it.each(CHANGES)("$does the change from $from to $to", async ({ from, to, does }) => {
    stage(from);

    const { phase } = await stored();
    const change = () => {
      instance.database.exec(
        "update restores set state = ?, phase = ?, failure = ?, parts_released = ?",
        to,
        phaseIn(to, phase),
        to === "failed" ? "format" : null,
        to === "failed" ? 1 : 0,
      );
    };

    if (does === "refuses") assert.throws(change, REFUSED_BY_DATABASE);
    else change();

    assert.equal((await stored()).state, does === "refuses" ? from : to);
  });

  it.each([
    `part_manifest = '{"1":"x"}'`,
    "phase = 'upload'",
    "phase = 'unknown'",
    "parts_released = 1",
  ])("refuses a running Restore %s", (change) => {
    stage("running");
    assert.throws(() => {
      instance.database.exec(`update restores set ${change}`);
    }, REFUSED_BY_DATABASE);
  });
});

async function unmoved(send: Move["send"], sent: Partial<RestoreRow> = {}): Promise<void> {
  const before = await stored();

  await instance.core.db.batch([send(instance.core.db, { ...before, ...sent })]);
  assert.deepEqual(await stored(), before);
}

describe("a Restore stays as it is when only the state fits the event", () => {
  it("keeps a Restore that wrote records out of the short cancel, and one that wrote none out of the undo", async () => {
    stage("paused", { wrote: true });
    await unmoved((db, { id }) => unwrittenCancelled(db, id).write);
    assert.equal(
      await guardHolds(instance.core.db, unwrittenCancelled(instance.core.db, 1).holds),
      false,
    );

    instance.database.exec("update restores set wrote = 0");
    await unmoved((db, { id }) => undoStarted(db, id).write);
    assert.equal(await guardHolds(instance.core.db, undoStarted(instance.core.db, 1).holds), false);
  });

  it("moves no failed Restore that a newer one follows", async () => {
    stage("failed");
    stage("done", { id: 2 });
    await unmoved((db, { id }) => unwrittenCancelled(db, id).write);

    instance.database.exec("update restores set wrote = 1 where id = 1");
    await unmoved((db, { id }) => undoStarted(db, id).write);
  });

  it("starts, refuses and cancels no upload that changed since it was read", async () => {
    const { db } = instance.core;

    stage("uploading");

    const other = [{ createdAt: 2 }, { partManifest: '{"1":"x"}' }];

    for (const sent of other) {
      const read = { ...(await stored()), ...sent };

      assert.equal(await guardHolds(db, restoreStarted(db, read, READY).holds), false);
      await unmoved((database, run) => startRefused(database, run, "too-many-entries"), sent);
    }

    await unmoved(uploadCancelled, { createdAt: 2 });
    assert.equal(await guardHolds(db, restoreStarted(db, await stored(), READY).holds), true);
    assert.equal(await guardHolds(db, restoreStarted(db, await stored(), sql`0`).holds), false);
  });

  it("keeps an upload that got a part within the day", async () => {
    stage("uploading", { touchedAt: Date.now() - RESTORE_PARTS_KEEP_MS + 60_000 });
    await unmoved((db) => abandonedUploadsCancelled(db));
  });

  it("resumes a paused Restore up to the day before the last sweep, and releases its parts after it", async () => {
    const swept = RESTORE_PARTS_KEEP_MS + STAGED_AT;
    const { database } = instance;

    stage("paused");
    database.exec("insert into scheduled_runs (task, last_run_at) values ('sweep', ?)", swept);
    await unmoved((db) => unresumablePartsReleased(db));
    assert.equal(
      await guardHolds(instance.core.db, restoreResumed(instance.core.db, 1).holds),
      true,
    );

    database.exec("update scheduled_runs set last_run_at = ? where task = 'sweep'", swept + 1);
    await unmoved((db, { id }) => restoreResumed(db, id).write);
    await unresumablePartsReleased(instance.core.db);
    assert.equal((await stored()).partsReleased, true);

    database.exec("update scheduled_runs set last_run_at = 0 where task = 'sweep'");
    await unmoved((db, { id }) => restoreResumed(db, id).write);
  });
});

function held() {
  return ["restores", "jobs", "restore_changes", "tags"].map((table) =>
    instance.database.rows(z.unknown(), `select * from ${table} order by rowid`),
  );
}

const REFUSED = [
  { event: "start", states: STATES.filter((state) => state !== "uploading"), send: startRestore },
  { event: "resume", states: STATES.filter((state) => state !== "paused"), send: resumeRestore },
  { event: "cancel", states: ["done", "cancelling"] as const, send: cancelRestore },
].flatMap(({ event, states, send }) => states.map((state) => ({ event, state, send })));

describe("a refused event leaves the jobs, the noted changes and the library alone", () => {
  it.each(REFUSED)("does not $event a Restore that is $state", async ({ state, send }) => {
    const { database } = instance;

    database.exec("insert or ignore into tags (id, key, name) values (1, 'sun', 'Sun')");
    stage(state, { wrote: true });
    database.exec(
      "insert into jobs (kind, restore_id, state, next_attempt_at, attempts, stale_requeues) values ('restore', 1, 'queued', ?, 0, 0)",
      Date.now() + 3_600_000,
    );

    const before = held();

    await send(instance.core, 1);
    assert.deepEqual(held(), before);
  });
});

it("saves with the first record that the library holds records, and undoes it all on Cancel", async (t) => {
  const source = await Instance.start();
  t.onTestFinished(() => source.close());
  await source.setUp();
  await savedLibrary(source, { inlineText: 2, linkOnly: 0, fileText: 0 });

  const zip = await exportedZip(source);
  const targets: Array<Instance> = [];
  let seen = 0;

  const target = await Instance.start({
    wrapDatabase: (db) => {
      const batch = db.batch.bind(db);

      db.batch = async (statements) => {
        const answer = await batch(statements);
        const [watched] = targets;

        if (watched === undefined || seen > 0 || watched.database.rowCount("items") === 0) {
          return answer;
        }

        seen += 1;
        assert.equal(watched.database.rowCount("restores", "wrote = 1"), 1);
        assert.equal((await watched.send("DELETE", "/api/restore/1")).status, 202);

        return answer;
      };

      return db;
    },
  });
  t.onTestFinished(() => target.close());
  await target.setUp();
  targets.push(target);
  await startedRestore(target, zip);
  await settledRestore(target, ["cancelled"]);

  assert.equal(seen, 1);
  assert.equal(target.database.rowCount("items"), 0);
});
