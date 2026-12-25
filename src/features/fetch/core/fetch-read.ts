import { pageHostRefusal } from "../../../core/contract/supplied-page.ts";
import type { CapturedPage } from "../../../core/kernel/captured-page.ts";
import type { ClaimedIntakeJob, JobPorts } from "../../../core/kernel/job-outcome.ts";
import type { Concluded } from "../../media/core/details.ts";
import { pluginsAlwaysFirst } from "../../media/core/source-reader.ts";
import type { SourceOpening, SourceRead } from "../../media/core/source-reader.ts";
import { suppliedDetails } from "./page-source-reader.ts";
import { pluginPage } from "./plugin-fetch.ts";
import { readerOf } from "./source-readers.ts";

type Readable = Extract<SourceOpening, { kind: "readable" }>;

async function opened(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
): Promise<Readonly<SourceOpening>> {
  const reader = readerOf(job.address);

  return (
    (await reader.opened?.(ports, job)) ?? {
      kind: "readable",
      pluginsFirst: pluginsAlwaysFirst,
      read: async (deadline) => ({
        kind: "fetched",
        fetched: await reader.details(ports, job.address, job.attempts, deadline),
      }),
    }
  );
}

async function fetchedByPlugin(
  { fetchers, pages }: JobPorts,
  { address }: Readonly<ClaimedIntakeJob>,
  { pluginsFirst }: Readable,
  deadline: AbortSignal,
): Promise<Concluded | null> {
  if (fetchers.length === 0 || pageHostRefusal(address) !== null) return null;

  if (!(await pluginsFirst())) return null;

  const result = await pluginPage(fetchers, address, deadline);

  if (result.kind === "unclaimed") return null;

  return result.kind === "failed"
    ? { status: result.status }
    : suppliedDetails(pages, result.page, address, deadline);
}

async function readCaptured(
  { pages }: JobPorts,
  { page, address }: Readonly<CapturedPage>,
  deadline: AbortSignal,
): Promise<SourceRead> {
  const fetched = await suppliedDetails(pages, page, address, deadline);

  if (fetched.status === "timeout") throw new Error("The reader timed out on a supplied page");

  return { kind: "fetched", fetched };
}

export async function readJob(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  captured: Readonly<CapturedPage> | null,
  deadline: AbortSignal,
): Promise<SourceRead> {
  if (captured !== null) return readCaptured(ports, captured, deadline);

  const opening = await opened(ports, job);

  if (opening.kind === "settled") return opening;

  const byPlugin = await fetchedByPlugin(ports, job, opening, deadline);

  return byPlugin === null ? opening.read(deadline) : { kind: "fetched", fetched: byPlugin };
}
