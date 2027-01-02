import assert from "node:assert/strict";

import type { TestContext } from "vitest";
import { z } from "zod";

import { DAY_MS, MINUTE_MS, startOfUtcDay } from "../src/core/contract/time-units.ts";
import {
  MICROS_PER_USD,
  X_API_BATCH_ID_MICROS,
  X_API_USAGE_READ_MICROS,
  XApiSettingsViewSchema,
} from "../src/core/contract/x-api-contract.ts";
import { utcDayOf } from "../src/features/x/core/x-api-spend.ts";
import { atClock } from "./clock-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { checkedByX, removalOf } from "./x-check-fixtures.ts";

interface Job {
  readonly id: string;
  readonly name: string;
  status: "created" | "in_progress" | "complete" | "failed" | "cancelled";
  ids: ReadonlyArray<string>;
}

const CheckSchema = z.object({
  state: z.string(),
  reason: z.string().nullable(),
  slice: z.string(),
  bound: z.string().nullable(),
  ids: z.number(),
});

const active = ({ status }: Readonly<Job>) => status === "created" || status === "in_progress";

export class XOverDays {
  readonly gone = new Set<string>();
  readonly lists: Array<ReadonlyArray<string>> = [];
  ends: "complete" | "failed" = "complete";
  cancels = true;
  keepsAnswerOfUpload = false;
  bills = false;
  billedMicros = 0;
  balanceUsd: number | null = null;
  instead: ((call: string) => Response | null) | null = null;
  readonly #jobs: Array<Job> = [];

  get #job(): Job | undefined {
    return this.#jobs.at(-1);
  }

  async answer(request: Request): Promise<Response> {
    const { origin, pathname } = new URL(request.url);
    const call = `${request.method} ${pathname}`;
    const job = this.#job;
    const told = (shown: Readonly<Job>) => ({
      id: shown.id,
      name: shown.name,
      status: shown.status,
      upload_url: `${origin}/upload`,
      download_url: `${origin}/results`,
    });

    const other = this.instead?.(call) ?? null;

    if (other !== null) return other;

    if (call === "GET /2/usage/credits") {
      if (this.balanceUsd === null) return new Response(null, { status: 500 });

      this.#bill(X_API_USAGE_READ_MICROS);

      return Response.json({
        data: { total_balance: this.balanceUsd - this.billedMicros / MICROS_PER_USD },
      });
    }

    if (call === "POST /2/compliance/jobs") {
      const { name } = z.object({ name: z.string() }).parse(await request.json());

      if (job !== undefined && active(job)) return new Response(null, { status: 409 });

      const made: Job = { id: String(this.#jobs.length + 1), name, status: "created", ids: [] };

      this.#jobs.push(made);

      return Response.json({ data: told(made) });
    }

    if (job === undefined) return new Response(null, { status: 404 });

    switch (call) {
      case "GET /2/compliance/jobs":
        return Response.json({ data: active(job) ? [told(job)] : [] });
      case "PUT /upload":
        job.ids = (await request.text()).trim().split("\n");
        job.status = "in_progress";
        this.lists.push(job.ids);

        return new Response(null, { status: this.keepsAnswerOfUpload ? 500 : 200 });
      case "GET /results":
        return new Response(
          job.ids
            .filter((id) => this.gone.has(id))
            .map((id) => removalOf(id))
            .join("\n"),
        );
      case `DELETE /2/compliance/jobs/${job.id}`:
        if (this.cancels) job.status = "cancelled";

        return new Response(null, { status: this.cancels ? 200 : 500 });
      case `GET /2/compliance/jobs/${job.id}`:
        return Response.json({ data: told(job) });
      default:
        return new Response(null, { status: 404 });
    }
  }

  finish(): void {
    const job = this.#job;

    if (job?.status !== "in_progress") return;

    job.status = this.ends;
    this.#bill(job.ids.length * X_API_BATCH_ID_MICROS);
  }

  #bill(micros: number): void {
    if (this.bills) this.billedMicros += micros;
  }
}

export async function overDays(t: Pick<TestContext, "onTestFinished">) {
  const { instance } = await checkedByX(t);
  const x = new XOverDays();
  const server = await listening((request: Request) => x.answer(request));
  const first = startOfUtcDay(Date.now()) + DAY_MS;

  t.onTestFinished(() => server.stop());
  Object.assign(instance.core.config, { xApiOrigin: server.url });

  const timeOf = (day: number, minute: number) => first + day * DAY_MS + minute * MINUTE_MS;
  const tick = (day: number, minute: number) =>
    atClock(
      () => timeOf(day, minute),
      () => instance.tick(),
    );

  return {
    instance,
    x,
    timeOf,
    tick,
    day: async (day: number) => {
      const before = x.lists.length;

      await tick(day, 1);
      await tick(day, 2);
      x.finish();
      for (const minute of [3, 4, 70, 800]) await tick(day, minute);

      return x.lists.slice(before);
    },
    limit: async (checkLimitMicros: number) => {
      const { itemLimitMicros, dayLimitMicros, ...saved } = await instance.read(
        "GET",
        "/api/settings/x-api",
        XApiSettingsViewSchema,
      );
      const { status } = await instance.send("PUT", "/api/settings/x-api/limits", {
        checkLimitMicros,
        itemLimitMicros,
        dayLimitMicros,
        previous: { checkLimitMicros: saved.checkLimitMicros, itemLimitMicros, dayLimitMicros },
      });

      assert.equal(status, 200);
    },
    die: () => {
      instance.database.exec("delete from scheduled_runs where task glob 'x-check-lease:*'");
    },
    addReplies: (item: number, firstId: bigint, count: number) => {
      const ids = Array.from({ length: count }, (_, place) => String(firstId + BigInt(place)));

      instance.database.exec(
        "insert into thread_comments (item_id, source, generation, position, id, depth, kind, eligible, by_author, kept) select ?, 'x', 1, 1000000 + cast(key as integer) + cast(? as integer), value, 1, 'comment', 0, 0, 0 from json_each(?)",
        item,
        instance.database.rowCount("thread_comments"),
        JSON.stringify(ids),
      );

      return ids;
    },
    check: () =>
      instance.database.rows(
        CheckSchema,
        "select state, reason, slice, bound, ids from x_checks where id = 1",
      )[0],
    spent: (day: number) =>
      instance.database.count(
        "select coalesce(max(check_micros), 0) as n from x_api_spend where day = ?",
        utcDayOf(timeOf(day, 0)),
      ),
  };
}
