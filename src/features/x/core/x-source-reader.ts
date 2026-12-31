import { sql } from "drizzle-orm";

import { statusIdOf } from "../../../core/contract/links.ts";
import { HOUR_MS } from "../../../core/contract/time-units.ts";
import { X_READER_API } from "../../../core/contract/x-api-contract.ts";
import { X_READER_BOT } from "../../../core/contract/x-settings-contract.ts";
import type { ClaimedIntakeJob, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { claimedBefore } from "../../../core/schema/job-tables.ts";
import { NOT_REQUESTED } from "../../source/core/details.ts";
import type { ClaimingReader, SourceRead } from "../../source/core/source-reader.ts";
import { NOT_REPEATED } from "./x-api-answer.ts";
import { keptCalls } from "./x-api-answers.ts";
import { apiPublished } from "./x-api-publish.ts";
import { fetchedByXApi } from "./x-api-read.ts";
import { itemPaid, utcDayOf } from "./x-api-spend.ts";
import { botFailureNote } from "./x-intake-state.ts";
import { xIntakeKind } from "./x-intake.ts";
import { xRouteOf } from "./x-reader.ts";
import type { XRoute } from "./x-reader.ts";

type ApiRoute = Extract<XRoute, { readonly kind: typeof X_READER_API }>;

async function paidReadLost(
  { db }: Readonly<Pick<JobPorts, "db">>,
  { attempts, itemId, nextAttemptAt }: Readonly<ClaimedIntakeJob>,
): Promise<boolean> {
  return (
    attempts > 0 && (await guardHolds(db, itemPaid(itemId, utcDayOf(nextAttemptAt - HOUR_MS))))
  );
}

async function readByApi(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  route: Readonly<ApiRoute>,
  deadline: AbortSignal,
): Promise<SourceRead> {
  const kept = claimedBefore(job) ? await keptCalls(ports.db, job.id) : [];

  if (kept.length === 0 && (await paidReadLost(ports, job))) {
    return { kind: "fetched", fetched: NOT_REPEATED };
  }

  const fetched = await fetchedByXApi(ports, job, route, kept, deadline);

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
  read: async (ports, job, deadline) => {
    const route = await xRouteOf(ports, job);

    if (route.kind === X_READER_BOT) {
      return { kind: "settled", outcome: await xIntakeKind.attempt(ports, job) };
    }

    if (route.kind === X_READER_API) return readByApi(ports, job, route, deadline);

    return {
      kind: "fetched",
      fetched: route.note === null ? NOT_REQUESTED : { ...NOT_REQUESTED, note: route.note },
    };
  },
  gaveUpNote: ({ id }) => botFailureNote(id),
};
