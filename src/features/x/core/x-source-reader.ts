import { sql } from "drizzle-orm";

import { statusIdOf } from "../../../core/contract/links.ts";
import { HOUR_MS } from "../../../core/contract/time-units.ts";
import { X_READER_API } from "../../../core/contract/x-api-contract.ts";
import { X_READER_BOT } from "../../../core/contract/x-settings-contract.ts";
import type { ClaimedIntakeJob, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { NOT_REQUESTED } from "../../source/core/details.ts";
import { pluginsAlwaysFirst } from "../../source/core/source-reader.ts";
import type { ClaimingReader, SourceRead } from "../../source/core/source-reader.ts";
import { apiPublished } from "./x-api-publish.ts";
import { fetchedByXApi } from "./x-api-read.ts";
import { itemSpentOn, utcDayOf } from "./x-api-spend.ts";
import { botFailureNote } from "./x-intake-state.ts";
import { xIntakeKind } from "./x-intake.ts";
import { xRouteOf } from "./x-reader.ts";
import type { XRoute } from "./x-reader.ts";

type ApiRoute = Extract<XRoute, { readonly kind: typeof X_READER_API }>;

async function paidReadLost(
  { db }: Readonly<Pick<JobPorts, "db">>,
  { attempts, itemId }: Readonly<Pick<ClaimedIntakeJob, "attempts" | "itemId">>,
): Promise<boolean> {
  if (attempts === 0) return false;

  const now = Date.now();
  const days = [...new Set([now, now - HOUR_MS].map((at) => utcDayOf(at)))];
  const spent = await Promise.all(days.map((day) => itemSpentOn(db, itemId, day)));

  return spent.some((micros) => micros > 0);
}

async function readByApi(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  route: Readonly<ApiRoute>,
  deadline: AbortSignal,
): Promise<SourceRead> {
  if (await paidReadLost(ports, job)) {
    return { kind: "fetched", fetched: { status: "unreadable", note: "api-not-repeated" } };
  }

  const fetched = await fetchedByXApi(ports, job, route, deadline);

  if (fetched.status === "x-api") {
    return { kind: "settled", outcome: await apiPublished(ports, job, fetched, deadline) };
  }

  if (fetched.status !== "waiting") return { kind: "fetched", fetched };

  const { readyWhen = sql`0` } = fetched;

  return {
    kind: "fetched",
    fetched: { ...fetched, readyWhen: sql`(${readyWhen}) or ${route.changed}` },
  };
}

export const xReader: ClaimingReader = {
  takes: (address) => statusIdOf(address) !== null,
  details: () => Promise.resolve(NOT_REQUESTED),
  opened: async (ports, job) => {
    const route = await xRouteOf(ports, job);

    if (route.kind === X_READER_BOT) {
      return { kind: "settled", outcome: await xIntakeKind.attempt(ports, job) };
    }

    return {
      kind: "readable",
      pluginsFirst: pluginsAlwaysFirst,
      read: (deadline) =>
        route.kind === X_READER_API
          ? readByApi(ports, job, route, deadline)
          : Promise.resolve({
              kind: "fetched",
              fetched: route.note === null ? NOT_REQUESTED : { ...NOT_REQUESTED, note: route.note },
            }),
    };
  },
  gaveUpNote: ({ id }) => botFailureNote(id),
};
