import { LogPageSchema } from "../../../src/core/contract/log-contract.ts";
import type { LogPage } from "../../../src/core/contract/log-contract.ts";
import { parsedFrom, withCursor } from "../base/calls.ts";
import { usePagedRead } from "../kit/use-paged-read.ts";
import type { PagedReads } from "../kit/use-paged-read.ts";

function fetchLog(cursor: string | null, signal: AbortSignal): Promise<LogPage> {
  return parsedFrom("GET", withCursor("/api/log", cursor), LogPageSchema, { signal });
}

const LOG_READS: PagedReads<LogPage, LogPage> = {
  first: (signal) => fetchLog(null, signal),
  after: fetchLog,
};

function withMoreEntries(shown: Readonly<LogPage>, added: Readonly<LogPage>): LogPage {
  return { ...added, entries: [...shown.entries, ...added.entries] };
}

export function useLogPage() {
  return usePagedRead(LOG_READS, withMoreEntries);
}
