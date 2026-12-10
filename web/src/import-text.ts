import { byteSize, groupedNumber } from "../../src/core/contract/format.ts";
import type { ImportList, LineRange, SkipReason } from "../../src/core/contract/import-list.ts";
import { BODY_LIMIT_BYTES, REDDIT_WINDOW_REQUESTS } from "../../src/core/contract/limits.ts";
import { shownUrl } from "../../src/core/contract/link-place.ts";
import type { CliProvider } from "../../src/core/contract/provider-families.ts";
import { filled } from "./filled.ts";
import type { BatchRefusal, FailedEnding } from "./import-run.ts";
import { plural } from "./plural.ts";
import { RETRY_LABEL } from "./text.ts";

export const IMPORT = {
  settingsLink: "Import",
  title: "Import",
  boxLabel: "Links",
  boxHint: "One link per line",
  fileLabel: "From a file",
  fileHint:
    "Reads one link per line, or a permalink or url column if the first line names one (as in Reddit’s saved_posts.csv). Choosing a file replaces what’s in Links.",
  fileButton: "Choose file",
  fileFailed: "Couldn’t read the file.",
  checking: "Checking this list…",
  checkFailed: "Couldn’t check whether this list was imported before.",
  retry: RETRY_LABEL,
  resumeComplete: "This whole list was already imported.",
  start: "Start import",
  startNeedsLinks: "No links yet",
  reading: "Reading the file…",
  resume: "Resume import",
  again: "Import again",
  progressLabel: "Import progress",
  countsNote:
    "Known links are already in the library and stay unchanged. Blocked links use private or local addresses that aren’t reachable from the public internet.",
  stop: "Stop",
  stopping: "Stopping…",
  stoppingStatus: "Stopping once the links being sent are handled…",
  waiting:
    "The instance is slow to answer. Waiting to confirm whether the last links sent were handled…",
  finished: "Import finished.",
  noProvider: "Imported links are added now. Save a provider to make their digests.",
  redditUnreadableFilled:
    "Threadsift can’t open your saved Reddit session. Until you reconnect it, Reddit links fall back to the Arctic Shift archive, or stay link-only items without their threads.",
  redditUnreadableLinkOnly:
    "Threadsift can’t open your saved Reddit session, so Reddit links stay link-only items without their threads. Reconnect your account, or save threads from your tab with the browser extension.",
  redditSettingsLink: "Reddit account settings",
} as const;

const REDDIT_WAIT_ONE = `Reddit allows about ${String(REDDIT_WINDOW_REQUESTS)} requests every 10 minutes. If a long thread uses them up, Threadsift waits up to 10 minutes, or up to an hour if Reddit limits requests. Any wait time shows in the library.`;

const REDDIT_WAIT_MANY = `Reddit allows about ${String(REDDIT_WINDOW_REQUESTS)} requests every 10 minutes. When those run out, Threadsift waits up to 10 minutes, or up to an hour if Reddit limits requests. Each link’s wait time shows in the library.`;

const REDDIT_NOTE_ONE = `1 link is a Reddit post or comment. Threadsift reads it with the connected Reddit account. ${REDDIT_WAIT_ONE}`;

const REDDIT_NOTE_MANY = `{count} links are Reddit posts or comments. Threadsift reads them one at a time with the connected Reddit account. ${REDDIT_WAIT_MANY}`;

const REDDIT_DONE_ONE =
  "1 Reddit link saved. Threadsift reads it in the background and shows any wait in the library.";

const REDDIT_DONE_MANY =
  "{count} Reddit links saved. Threadsift reads them one at a time in the background and shows any wait in the library.";

const READY_SINGULAR = "{count} link ready";
const READY_PLURAL = "{count} links ready";

const SKIPPED: Readonly<Record<SkipReason, { singular: string; plural: string; lead: string }>> = {
  noLink: {
    singular: "1 line has no link and was skipped.",
    plural: "{count} lines have no link and were skipped.",
    lead: "Skipped lines",
  },
  tooLong: {
    singular: "1 link is too long to send and was skipped.",
    plural: "{count} links are too long to send and were skipped.",
    lead: "Skipped links",
  },
};

const SKIPPED_LINE = "Line {line}";
const SKIPPED_MORE = "and {count} more";
const MORE_LINES = "{count} more";

const RESUME_PARTIAL =
  "An earlier import handled {done} of {total} links. Resume import sends the remaining links.";

const PROGRESS_ONE = "{done} of {count} link";
const PROGRESS_MANY = "{done} of {count} links";
const STOPPED = "Import stopped with {done} of {total} links handled.";

const PLAN_NOTICE =
  "Your provider is {provider}, so an import can use up your plan’s limits. A provider with an API key is a better fit.";

const FAILED = {
  restoring:
    "Import stopped with {done} of {total} links handled. Nothing can be added during a restore. Wait for it to finish, or cancel it under Backup in Settings, then choose Resume import.",
  network:
    "Import stopped with {done} of {total} links handled. Couldn’t reach the instance. Check your connection, then choose Resume import.",
  unconfirmed:
    "Import stopped with {done} of {total} links handled. The instance didn’t answer in time, so the last links sent aren’t confirmed. Choose Resume import to check progress and send the rest.",
} as const;

const REFUSED = {
  badLink:
    "Import stopped with {done} of {total} links handled (HTTP {status}). The instance refused line {line} ({link}). Links already added return as known. Remove that line from Links, then import again.",
  badLinks:
    "Import stopped with {done} of {total} links handled (HTTP {status}). The instance refused lines {lines} ({link}). Links already added return as known. Remove those lines from Links, then import again.",
  badPosition:
    "Import stopped with {done} of {total} links handled (HTTP {status}). The instance rejected the progress count. Choose Resume import to read the count again.",
  badFormat:
    "Import stopped with {done} of {total} links handled (HTTP {status}). The instance couldn’t read the sent links. Choose Resume import to retry, or fix the list in Links and import again.",
  tooLarge: `Import stopped with {done} of {total} links handled (HTTP {status}). A proxy refused the request as too large. Raise the proxy’s size limit to at least ${byteSize(BODY_LIMIT_BYTES)}, then choose Resume import.`,
  limit:
    "Import stopped with {done} of {total} links handled (HTTP {status}). The instance or a proxy limited requests. Wait a few minutes, then choose Resume import.",
  otherStatus:
    "Import stopped with {done} of {total} links handled (HTTP {status}). Choose Resume import to try again.",
} as const;

const UNCOUNTED_ONE =
  "The outcome of {count} link is missing from these counts because the instance was slow to answer.";

const UNCOUNTED_MANY =
  "The outcomes of {count} links are missing from these counts because the instance was slow to answer.";

const COUNTS = {
  added: "{count} added",
  known: "{count} known",
  refused: "{count} blocked",
} as const;

const PLAN_NAMES: Readonly<Record<CliProvider, string>> = {
  "claude-code": "Claude Code",
  codex: "Codex",
};

export function readyLabel(count: number): string {
  return plural(count, READY_SINGULAR, READY_PLURAL);
}

export function skippedLabel(reason: SkipReason, count: number): string {
  const { singular, plural: many } = SKIPPED[reason];

  return plural(count, singular, many);
}

export function skippedLead(reason: SkipReason): string {
  return SKIPPED[reason].lead;
}

export function skippedLineLabel(line: number): string {
  return filled(SKIPPED_LINE, { line: groupedNumber(line) });
}

export function skippedMoreLabel(count: number): string {
  return filled(SKIPPED_MORE, { count: groupedNumber(count) });
}

export function resumePartialLabel(done: number, total: number): string {
  return filled(RESUME_PARTIAL, { done: groupedNumber(done), total: groupedNumber(total) });
}

export function progressLabel(done: number, total: number): string {
  return plural(total, PROGRESS_ONE, PROGRESS_MANY, { done: groupedNumber(done) });
}

export function stoppedLabel(done: number, total: number): string {
  return filled(STOPPED, { done: groupedNumber(done), total: groupedNumber(total) });
}

function refusedByStatus(status: number): string {
  if (status === 400) return REFUSED.badFormat;
  if (status === 413) return REFUSED.tooLarge;
  if (status === 429) return REFUSED.limit;

  return REFUSED.otherStatus;
}

const LINES_SHOWN = 5;

const LIST = new Intl.ListFormat("en", { type: "conjunction" });

function rangeLabel({ first, last }: Readonly<LineRange>): string {
  return first === last ? groupedNumber(first) : `${groupedNumber(first)}-${groupedNumber(last)}`;
}

function linesLabel(places: ReadonlyArray<LineRange>): string {
  const more = places.length - LINES_SHOWN;
  const shown = places.slice(0, LINES_SHOWN).map((place) => rangeLabel(place));

  return LIST.format(
    more > 0 ? [...shown, filled(MORE_LINES, { count: groupedNumber(more) })] : shown,
  );
}

type Counted = Readonly<{ done: string; total: string }>;
type Listed = Readonly<Pick<ImportList, "links" | "rows">>;

function refusedLabel({ status, fault }: Readonly<BatchRefusal>, counts: Counted, list: Listed) {
  const values = { ...counts, status: String(status) };

  if (fault.kind === "position") return filled(REFUSED.badPosition, values);

  const link = fault.kind === "link" ? list.links[fault.index] : undefined;
  const places = fault.kind === "link" ? list.rows[fault.index] : undefined;
  const first = places?.[0];

  if (link === undefined || places === undefined || first === undefined) {
    return filled(refusedByStatus(status), values);
  }

  const shown = shownUrl(link);

  return places.length === 1 && first.first === first.last
    ? filled(REFUSED.badLink, { ...values, line: groupedNumber(first.first), link: shown })
    : filled(REFUSED.badLinks, { ...values, lines: linesLabel(places), link: shown });
}

export function failedLabel(
  ending: FailedEnding,
  done: number,
  list: Readonly<ImportList>,
): string {
  const counts = { done: groupedNumber(done), total: groupedNumber(list.links.length) };

  return ending.kind === "rejected"
    ? refusedLabel(ending, counts, list)
    : filled(FAILED[ending.kind], counts);
}

export function uncountedLabel(count: number): string {
  return plural(count, UNCOUNTED_ONE, UNCOUNTED_MANY);
}

export function countLabel(count: number, kind: keyof typeof COUNTS): string {
  return filled(COUNTS[kind], { count: groupedNumber(count) });
}

export function planNoticeLabel(provider: CliProvider): string {
  return filled(PLAN_NOTICE, { provider: PLAN_NAMES[provider] });
}

export function redditNoteLabel(count: number, finished: boolean): string {
  return finished
    ? plural(count, REDDIT_DONE_ONE, REDDIT_DONE_MANY)
    : plural(count, REDDIT_NOTE_ONE, REDDIT_NOTE_MANY);
}
