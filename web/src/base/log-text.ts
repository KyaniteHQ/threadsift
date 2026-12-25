import type { LogAction } from "../../../src/core/contract/log-actions.ts";
import { filled } from "./filled.ts";

export const LOG_PAGE = {
  masthead: "Log",
  title: "Log",
  loading: "Loading the log…",
  emptyHeading: "Nothing in the log yet",
  loadMoreFailed: "Couldn’t load more of the log.",
} as const;

const EMPTY_LINE = "The log began on {date}. Changes the agent makes from then on appear here.";

export function logEmptyLine(date: string): string {
  return filled(EMPTY_LINE, { date });
}

export const LOG_CHANGES = {
  ingest: "Digest added",
  digest: "Digest replaced",
  topic: "Topic created",
  overview: "Overview written",
  related: "Related items picked",
  merge: "Tag merged",
  "merge-topic": "Topic merged",
  "vault-file-skipped": "Vault file skipped",
  "vault-file-conflict": "Vault file conflict",
} as const satisfies Readonly<Record<LogAction, string>>;

export function mergeLabel(from: string, into: string): string {
  return filled("{from} into {into}", { from, into });
}
