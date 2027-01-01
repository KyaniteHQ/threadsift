import { pause } from "../../../core/contract/pause.ts";
import { resourcesMicros } from "../../../core/contract/x-api-contract.ts";
import type { XApiResources } from "../../../core/contract/x-api-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { JobClaim } from "../../../core/schema/schema.ts";
import { meteredGet } from "./x-api-metered.ts";
import type { Metered } from "./x-api-metered.ts";
import { isSearch } from "./x-api-plan.ts";
import type { XApiRequest } from "./x-api-plan.ts";
import { itemSpentOn, otherCallRuns, spentOn, utcDayOf } from "./x-api-spend.ts";

const SEARCH_SPACING_MS = 1000;

export type ReadPorts = Pick<Ports, "db" | "secrets" | "config" | "network">;

export interface Run {
  readonly ports: Readonly<ReadPorts>;
  readonly job: JobClaim & Readonly<{ itemId: number }>;
  readonly callsKept: number;
  readonly token: string;
  readonly itemLimitMicros: number;
  readonly dayLimitMicros: number;
  readonly signal: AbortSignal;
}

export interface Tally {
  readonly requests: number;
  readonly counted: XApiResources;
  readonly lastSearchAt: number | null;
}

export function spentBy(tally: Readonly<Tally>): number {
  return resourcesMicros(tally.counted);
}

export async function sent(
  run: Readonly<Run>,
  tally: Readonly<Tally>,
  request: Readonly<XApiRequest>,
): Promise<{ readonly sent: Metered; readonly tally: Tally } | null> {
  if (isSearch(request) && tally.lastSearchAt !== null) {
    await pause(
      Math.max(0, tally.lastSearchAt + SEARCH_SPACING_MS - performance.now()),
      run.signal,
    );
  }

  const answer = await meteredGet(
    {
      db: run.ports.db,
      dayLimitMicros: run.dayLimitMicros,
      item: { id: run.job.itemId, limitMicros: run.itemLimitMicros },
      call: { job: run.job, position: run.callsKept + tally.requests, asked: request },
      price: { kind: "resources", worst: request.worst },
    },
    {
      request: run.ports.network.request,
      origin: run.ports.config.xApiOrigin,
      token: run.token,
      path: request.path,
      signal: run.signal,
    },
  );

  if (answer === null) return null;

  const { charge } = answer;

  return {
    sent: answer,
    tally: {
      requests: tally.requests + 1,
      counted: {
        posts: tally.counted.posts + charge.posts,
        users: tally.counted.users + charge.users,
        media: tally.counted.media + charge.media,
      },
      lastSearchAt: isSearch(request) ? performance.now() : tally.lastSearchAt,
    },
  };
}

export interface Room {
  readonly day: string;
  readonly spentMicros: number;
  readonly left: number;
  readonly leftOnceSettled: number;
}

export async function roomFor(run: Readonly<Run>): Promise<Room> {
  const day = utcDayOf(Date.now());
  const [today, item, isOtherCalling] = await Promise.all([
    spentOn(run.ports.db, day),
    itemSpentOn(run.ports.db, run.job.itemId, day),
    otherCallRuns(run.ports.db, run.job.itemId),
  ]);

  const ofItem = run.itemLimitMicros - item;
  const ofDay = run.dayLimitMicros - today.micros;
  const ofDayOnceSettled = isOtherCalling
    ? Math.max(ofDay, run.dayLimitMicros - resourcesMicros({ ...today, media: 0 }))
    : ofDay;

  return {
    day,
    spentMicros: today.micros,
    left: Math.min(ofItem, ofDay),
    leftOnceSettled: Math.min(ofItem, ofDayOnceSettled),
  };
}
