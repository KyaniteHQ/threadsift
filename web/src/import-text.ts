import { groupedNumber } from "../../src/core/contract/format.ts";
import type { SkipReason } from "../../src/core/contract/import-list.ts";
import { REDDIT_WINDOW_REQUESTS } from "../../src/core/contract/limits.ts";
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
    "Threadsift reads one link per line, or one per row from a permalink or url column if the first line names one, as in Reddit’s saved_posts.csv. Choosing a file replaces what is in Links.",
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
    "Known links are already in the library and stay as they are. Blocked links use private or local addresses that can’t be reached from the public internet.",
  stop: "Stop",
  stopping: "Stopping…",
  stoppingStatus: "Stopping once the links being sent are saved…",
  waiting:
    "The instance is slow to answer. Waiting to confirm whether the last links sent were saved…",
  finished: "Import finished.",
  noProvider: "Imported links are added now. Save a provider so Threadsift can make their digests.",
  redditUnreadableFilled:
    "Threadsift can no longer open your saved Reddit session. Until you connect the account again, Threadsift tries to fill Reddit links from the Arctic Shift archive. Any link it can’t fill stays a link-only item, saved without its thread.",
  redditUnreadableLinkOnly:
    "Threadsift can no longer open your saved Reddit session. Reddit links stay link-only items, saved without their threads. Connect the account again, or save threads from your tab with the browser extension.",
  redditSettingsLink: "Reddit account settings",
} as const;

const REDDIT_WAIT_ONE = `Reddit allows about ${String(REDDIT_WINDOW_REQUESTS)} requests every 10 minutes. If a long thread uses them up, Threadsift waits up to 10 minutes, or up to an hour if Reddit reports too many requests. If the link waits, the library shows the time of its next check.`;

const REDDIT_WAIT_MANY = `Reddit allows about ${String(REDDIT_WINDOW_REQUESTS)} requests every 10 minutes. When those run out, Threadsift waits up to 10 minutes, or up to an hour if Reddit reports too many requests. The library shows each waiting link with the time of its next check.`;

const REDDIT_NOTE_ONE = `1 link is a Reddit post or comment. Threadsift reads it with the connected Reddit account. ${REDDIT_WAIT_ONE}`;

const REDDIT_NOTE_MANY = `{count} links are Reddit posts or comments. Threadsift reads them one at a time with the connected Reddit account. ${REDDIT_WAIT_MANY}`;

const REDDIT_DONE_ONE =
  "1 Reddit link is saved. Threadsift continues reading it in the background, and the library shows the link’s wait.";

const REDDIT_DONE_MANY =
  "{count} Reddit links are saved. Threadsift continues reading them one at a time in the background, and the library shows each link’s wait.";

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

const RESUME_PARTIAL =
  "An earlier import saved {done} of {total} links. Resume import sends the remaining links.";

const PROGRESS_ONE = "{done} of {count} link";
const PROGRESS_MANY = "{done} of {count} links";
const STOPPED = "Import stopped with {done} of {total} links saved.";

const PLAN_NOTICE =
  "Your provider is {provider}, so an import can use up your plan’s limits. A provider with an API key is a better fit.";

const FAILED = {
  restoring:
    "Import stopped with {done} of {total} links saved. Nothing can be saved during a restore. Finish or cancel the restore in Backup in Settings, then choose Resume import.",
  network:
    "Import stopped with {done} of {total} links saved. Couldn’t reach the instance. Check the connection to the instance, then choose Resume import.",
  unconfirmed:
    "Import stopped with {done} of {total} links confirmed. The instance didn’t answer in time, so Threadsift doesn’t know whether the last links sent were saved. Choose Resume import to check how far the instance got and either continue with the next link or send those links again.",
} as const;

const REFUSED = {
  badLink:
    "Import stopped with {done} of {total} links saved (HTTP {status}). The instance refused link {number} ({link}) because it doesn’t accept that address. Any links already saved count as known. Remove that link from Links, then choose Start import.",
  badPosition:
    "Import stopped with {done} of {total} links saved (HTTP {status}). The instance refused the count of done links sent to it. Choose Resume import to read the count from the instance again.",
  badFormat:
    "Import stopped with {done} of {total} links saved (HTTP {status}). The instance refused the links because it couldn’t read them. Check the list in Links, then choose Resume import.",
  tooLarge:
    "Import stopped with {done} of {total} links saved (HTTP {status}). The request was larger than the instance or a proxy in front of it accepts. Choose Resume import. If it happens again, check the proxy’s request size limit.",
  limit:
    "Import stopped with {done} of {total} links saved (HTTP {status}). A request limit was reached on the instance or a proxy in front of it. Wait a few minutes, then choose Resume import.",
  otherStatus:
    "Import stopped with {done} of {total} links saved (HTTP {status}). The instance refused the links. Choose Resume import to try again.",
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

function refusedTemplate({ status, fault }: Readonly<BatchRefusal>): string {
  if (fault?.kind === "position") return REFUSED.badPosition;
  if (fault?.kind === "link") return REFUSED.badLink;
  if (status === 400) return REFUSED.badFormat;
  if (status === 413) return REFUSED.tooLarge;
  if (status === 429) return REFUSED.limit;
  return REFUSED.otherStatus;
}

export function failedLabel(ending: FailedEnding, done: number, total: number): string {
  const counts = { done: groupedNumber(done), total: groupedNumber(total) };
  if (ending.kind !== "rejected") return filled(FAILED[ending.kind], counts);

  const { fault } = ending;

  return filled(refusedTemplate(ending), {
    ...counts,
    status: String(ending.status),
    number: fault?.kind === "link" ? groupedNumber(done + fault.index + 1) : "",
    link: fault?.kind === "link" ? shownUrl(fault.link) : "",
  });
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
