import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { X_API_POST_MICROS } from "../src/core/contract/x-api-contract.ts";
import { startedBatch } from "../src/features/x/core/x-check-batch.ts";
import { reservationOf } from "../src/features/x/core/x-check-charge.ts";
import { lookedChunk } from "../src/features/x/core/x-check-chunk.ts";
import { endedBatch } from "../src/features/x/core/x-check-end.ts";
import type { CheckLease } from "../src/features/x/core/x-check-lease.ts";
import {
  batchNeedMicros,
  checkRow,
  claimedRun,
  recordedRun,
} from "../src/features/x/core/x-check-state.ts";
import type { Instance } from "./instance.ts";
import { instanceConnection } from "./x-intake-rows.ts";
import { claimOf } from "./x-lease-evicted.ts";

const WINDOW_MS = 16 * 60_000;
const BALANCE_MICROS = 1_000_000;
const EVICT_LEASES = "delete from scheduled_runs where task glob 'x-check-lease:*'";
const WRITES_RUN = (text: string) => text.startsWith('update "x_checks"');
const NEVER = () => false;
const WRITES_COUNTER = (text: string) => text.startsWith('insert into "x_api_spend"');
const WRITES_CLAIM = (text: string) => text.startsWith('insert into "x_checks"');
const WRITES_SPEND = (text: string) => text.startsWith('update "x_api_spend"');
const READS_SPENT = "select coalesce(sum(check_micros), 0) as n from x_api_spend";
const OWNERSHIP_READ = (text: string) =>
  text.startsWith("select count(*)") && text.includes("scheduled_runs");

type Leased = <Result>(
  at: number,
  work: (lease: Readonly<CheckLease>) => Promise<Result>,
) => Promise<Result | null>;

export const LOST_SEEN = {
  looked: {
    evictedFirst: { answer: null, reserved: false, spentAtWrite: [] },
    afterIncrement: { answer: null, reserved: false, spentAtWrite: [X_API_POST_MICROS] },
  },
  settled: {
    kept: { answer: "ran", state: "done", reservations: 1 },
    lost: { answer: null, state: "done", reservations: 1 },
  },
  started: {
    afterReservation: { answer: null, scheduled: "running", reserved: true },
    afterOwnershipRead: { answer: "ran", scheduled: "running", reserved: true },
    afterBalanceWrite: { answer: null, scheduled: "running", reserved: true },
    afterIncrement: { answer: "ran", scheduled: "running", reserved: false },
    afterClaim: { answer: "ran", scheduled: "running", reserved: false, spentAtWrite: [] },
  },
};

export async function lostSeen(t: TestContext, instance: Instance, leased: Leased, now: number) {
  const { core } = instance;
  const { db } = core;
  const connection = await instanceConnection(t, instance);
  const prepare = connection.prepare.bind(connection);
  const spent = () =>
    instance.database.count("select coalesce(sum(check_micros), 0) as n from x_api_spend");
  const spentAtWrite: Array<number> = [];
  const evictedAfter = (match: (text: string) => boolean, occurrence: number) => {
    let seen = 0;
    const mock = t.mock.method(connection, "prepare", (text: string) => {
      if (WRITES_RUN(text) || WRITES_SPEND(text)) {
        const [row] = prepare(READS_SPENT).all();

        spentAtWrite.push(Number(row?.["n"]));
      }

      const statement = prepare(text);

      if (!match(text)) return statement;

      seen += 1;

      if (seen !== occurrence) return statement;

      const all = statement.all.bind(statement);
      const run = statement.run.bind(statement);

      t.mock.method(statement, "all", (...bound: Parameters<typeof all>) => {
        const rows = all(...bound);

        connection.exec(EVICT_LEASES);

        return rows;
      });
      t.mock.method(statement, "run", (...bound: Parameters<typeof run>) => {
        const changes = run(...bound);

        connection.exec(EVICT_LEASES);

        return changes;
      });

      return statement;
    });

    return {
      [Symbol.dispose]: () => {
        mock.mock.restore();
      },
    };
  };
  const settled = async (at: number, losing: boolean) => {
    const reservation = reservationOf(1, at);
    const claim = {
      ...claimOf(at, 1),
      reservedMicros: reservation.micros,
      reservedDay: reservation.day,
    };
    const before = spent();

    instance.database.exec(
      "insert into x_api_spend (day, check_micros) values (?, ?) on conflict (day) do update set check_micros = check_micros + excluded.check_micros",
      reservation.day,
      reservation.micros,
    );

    const answer = await leased(at, async (lease) => {
      assert.equal(await claimedRun(db, claim, lease), "claimed");
      assert.ok(await recordedRun(db, claim, { now: at, balanceMicros: BALANCE_MICROS }, lease));

      using stopped = new DisposableStack();

      if (losing) stopped.use(evictedAfter(WRITES_RUN, 1));

      await endedBatch({ ports: core, token: "synthetic", fence: claim, lease }, { kind: "done" });

      return "ran";
    });
    const row = await checkRow(db, "schedule");

    return {
      answer,
      state: row?.state,
      reservations: (spent() - before) / batchNeedMicros(1),
    };
  };
  const started = async (at: number, match: (text: string) => boolean, occurrence: number) => {
    const before = spent();

    spentAtWrite.length = 0;

    const answer = await leased(at, async (lease) => {
      using stopped = new DisposableStack();

      stopped.use(evictedAfter(match, occurrence));
      await startedBatch(core, at, lease);

      return "ran";
    });

    return {
      answer,
      scheduled: (await checkRow(db, "schedule"))?.state === "claimed" ? "running" : "other",
      reserved: spent() > before,
    };
  };

  const looked = async (at: number, match: (text: string) => boolean) => {
    const before = spent();

    spentAtWrite.length = 0;

    const answer = await leased(at, async (lease) => {
      using stopped = new DisposableStack();

      stopped.use(evictedAfter(match, 1));

      if (match === NEVER) connection.exec(EVICT_LEASES);

      return await lookedChunk(core, ["1000000000000000099"], lease);
    });

    return {
      answer,
      reserved: spent() > before,
      spentAtWrite: spentAtWrite.map((micros) => micros - before),
    };
  };

  return {
    looked: {
      evictedFirst: await looked(now + 170 * WINDOW_MS, NEVER),
      afterIncrement: await looked(now + 175 * WINDOW_MS, WRITES_COUNTER),
    },
    settled: {
      kept: await settled(now + 110 * WINDOW_MS, false),
      lost: await settled(now + 120 * WINDOW_MS, true),
    },
    started: {
      afterReservation: await started(now + 130 * WINDOW_MS, WRITES_RUN, 1),
      afterOwnershipRead: await started(now + 140 * WINDOW_MS, OWNERSHIP_READ, 2),
      afterBalanceWrite: await started(now + 150 * WINDOW_MS, WRITES_RUN, 2),
      afterIncrement: await started(now + 165 * WINDOW_MS, WRITES_COUNTER, 1),
      afterClaim: {
        ...(await started(now + 160 * WINDOW_MS, WRITES_CLAIM, 1)),
        spentAtWrite: [...spentAtWrite],
      },
    },
  };
}
