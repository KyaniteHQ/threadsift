import type { LinkRoute } from "../../../core/contract/links.ts";
import { FETCH_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { pageHostRefusal } from "../../../core/contract/supplied-page.ts";
import { X_READER_API } from "../../../core/contract/x-api-contract.ts";
import { X_READER_BOT } from "../../../core/contract/x-settings-contract.ts";
import type { CapturedPage } from "../../../core/kernel/captured-page.ts";
import type { ClaimedIntakeJob, JobPorts } from "../../../core/kernel/job-outcome.ts";
import type { Concluded } from "../../media/core/details.ts";
import { fetchedWithThread } from "../../reddit/core/reddit-fetch.ts";
import { holdsNoThread } from "../../thread/core/thread-store.ts";
import { fetchedByXApi } from "../../x/core/x-api-read.ts";
import { noted, xRouteOf } from "../../x/core/x-reader.ts";
import type { XRead, XRoute } from "../../x/core/x-reader.ts";
import { fetchedOfRoute, linkRouteOf, suppliedDetails } from "./fetch-link.ts";
import { pluginPage } from "./plugin-fetch.ts";

type JobRead =
  | { readonly kind: "bot" }
  | {
      readonly kind: "fetched";
      readonly fetched: XRead;
      readonly deadline: AbortSignal;
    };

const BOT_READ: JobRead = { kind: "bot" };

export function isRedditJob({ address }: Readonly<ClaimedIntakeJob>): boolean {
  return linkRouteOf(address).kind === "reddit";
}

async function fetchedByPlugin(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  route: Readonly<LinkRoute>,
  deadline: AbortSignal,
): Promise<Concluded | null> {
  const { db, fetchers } = ports;

  if (fetchers.length === 0 || pageHostRefusal(job.address) !== null) return null;

  if (route.kind === "reddit" && !(await holdsNoThread(db, job.itemId))) return null;

  const result = await pluginPage(fetchers, job.address, deadline);

  if (result.kind === "unclaimed") return null;

  return result.kind === "failed"
    ? { status: result.status }
    : suppliedDetails(ports.pages, result.page, job.address, deadline);
}

async function fetchedByRoute(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  route: Readonly<LinkRoute>,
  reader: Readonly<XRoute>,
  deadline: AbortSignal,
): Promise<XRead> {
  if (route.kind === "reddit") return fetchedWithThread(ports, job, route, deadline);

  if (route.kind === "x") {
    return reader.kind === X_READER_API
      ? fetchedByXApi(ports, job, reader, deadline)
      : noted(await fetchedOfRoute(ports, route, job.address, job.attempts, deadline), reader);
  }

  return fetchedOfRoute(ports, route, job.address, job.attempts, deadline);
}

async function fetchedByLink(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  reader: Readonly<XRoute>,
  deadline: AbortSignal,
): Promise<XRead> {
  const route = linkRouteOf(job.address);

  return (
    (await fetchedByPlugin(ports, job, route, deadline)) ??
    (await fetchedByRoute(ports, job, route, reader, deadline))
  );
}

export async function readJob(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  captured: Readonly<CapturedPage> | null,
): Promise<JobRead> {
  const deadline = AbortSignal.timeout(FETCH_DEADLINE_MS);

  if (captured !== null) {
    const fetched = await suppliedDetails(ports.pages, captured.page, captured.address, deadline);

    if (fetched.status === "timeout") throw new Error("The reader timed out on a supplied page");

    return { kind: "fetched", fetched, deadline };
  }

  const reader = await xRouteOf(ports, job);

  if (reader.kind === X_READER_BOT) return BOT_READ;

  return { kind: "fetched", fetched: await fetchedByLink(ports, job, reader, deadline), deadline };
}
