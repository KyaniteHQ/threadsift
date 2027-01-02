import { pageHostRefusal } from "../../../core/contract/supplied-page.ts";
import type { ClaimedIntakeJob, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { isGist } from "../../github/core/gist-files.ts";
import type { CapturedPage } from "../../item/core/captured-page.ts";
import type { Concluded } from "../../source/core/details.ts";
import type { SourceRead } from "../../source/core/source-reader.ts";
import { pageDetails, suppliedDetails } from "./page-source-reader.ts";
import { pluginPage } from "./plugin-fetch.ts";
import { readerOf } from "./source-readers.ts";

async function fetchedByPlugin(
  { fetchers, pages }: JobPorts,
  { address }: Readonly<ClaimedIntakeJob>,
  deadline: AbortSignal,
): Promise<Concluded | null> {
  if (fetchers.length === 0 || pageHostRefusal(address) !== null || isGist(address)) return null;

  const result = await pluginPage(fetchers, address, deadline);

  if (result.kind === "unclaimed") return null;

  return result.kind === "failed"
    ? { status: result.status }
    : suppliedDetails(pages, result.page, address, deadline);
}

async function capturedDetails(
  { pages }: JobPorts,
  { page, address }: Readonly<CapturedPage>,
  deadline: AbortSignal,
): Promise<Concluded> {
  const fetched = await suppliedDetails(pages, page, address, deadline);

  if (fetched.status === "timeout") throw new Error("The reader timed out on a supplied page");

  return fetched.status === "ok" ? { ...fetched, sent: true } : fetched;
}

async function capturedGist(
  ports: JobPorts,
  captured: Readonly<CapturedPage>,
  deadline: AbortSignal,
): Promise<Concluded> {
  const read = await pageDetails(ports, captured.address, deadline);
  const code =
    (read.status === "ok" ? read.code : undefined) ?? ({ form: "gist", read: "no-text" } as const);

  if (code.read === "whole") return read;

  const details = await capturedDetails(ports, captured, deadline);

  return details.status === "ok" ? { ...details, code } : details;
}

export async function readJob(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  captured: Readonly<CapturedPage> | null,
  deadline: AbortSignal,
): Promise<SourceRead> {
  if (captured !== null) {
    const fetched = isGist(captured.address)
      ? await capturedGist(ports, captured, deadline)
      : await capturedDetails(ports, captured, deadline);

    return { kind: "fetched", fetched };
  }

  const reader = readerOf(job.address);

  if (reader.read !== undefined) return reader.read(ports, job, deadline);

  const fetched =
    (await fetchedByPlugin(ports, job, deadline)) ??
    (await reader.details(ports, job.address, job.attempts, deadline));

  return { kind: "fetched", fetched };
}
