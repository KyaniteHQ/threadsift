import { groupedNumber } from "../../../src/core/contract/format.ts";
import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { filled } from "../base/filled.ts";
import { linksNotKept, sentAs } from "./batch-run.ts";
import type { Ending, Progress } from "./batch-run.ts";

const SAVING = "Saving {count} links…";
export const STOPPING = "Stopping after the links that are being saved now…";
const HANDLED = "{done} of {total} links sent";
const STOPPED = "Stopped after {done} of {total} links";

const SAVED = "{count} saved";
const KNOWN = "{count} already here";
const HELD = "{count} in the library";
const NOTHING_SAVED = "Nothing saved";

const NOT_YET = "{count} not opened yet. Threadsift will open the rest in the next minutes.";

const UNOPENED = "{count} couldn’t be opened. Waiting links in the library shows why.";

const REFUSED =
  "{count} not saved, because the address isn’t reachable from the public internet or the link was removed at the same time.";

const TOO_LONG = "{count} too long to send with others. Paste a link like that on its own.";

const NAMED_MOST = 5;
const MORE = "and {count} more";

const REJECTED = "Threadsift refused the next links (HTTP {status}).";

const STOP_REASONS = {
  finished: null,
  stopped: null,
  left: "The page closed before the rest was sent. Try again sends it.",
  network: "Couldn’t reach Threadsift.",
  unanswered: "Threadsift didn’t answer in time.",
  restoring:
    "Nothing can be added during a restore. Wait for it to finish, or cancel it under Backup in Settings.",
} as const satisfies Readonly<Record<Exclude<Ending["kind"], "rejected">, string | null>>;

const counted = (template: string, count: number): string | null =>
  count === 0 ? null : filled(template, { count: groupedNumber(count) });

export const joined = (parts: ReadonlyArray<string | null>, separator: string): string | null =>
  parts.filter(Boolean).join(separator) || null;

export const savingTitle = (total: number): string =>
  filled(SAVING, { count: groupedNumber(total) });

const placeOf = (template: string, done: number, total: number): string =>
  filled(template, { done: groupedNumber(done), total: groupedNumber(total) });

export const progressNote = (progress: Progress, total: number): string =>
  placeOf(HANDLED, progress.sent.length, total);

export function endedTitle(progress: Progress, ending: Readonly<Ending>, total: number): string {
  if (ending.kind !== "finished") return placeOf(STOPPED, progress.sent.length, total);

  return (
    joined(
      [
        counted(SAVED, sentAs(progress, "added").length),
        counted(KNOWN, sentAs(progress, "known").length),
        counted(HELD, sentAs(progress, "held").length),
      ],
      ", ",
    ) ?? NOTHING_SAVED
  );
}

export const isWholeRun = (progress: Progress): boolean =>
  sentAs(progress, "added", "known", "held").length === progress.sent.length;

export function linksNamed(progress: Progress): ReadonlyArray<string> {
  const links = [...linksNotKept(progress), ...sentAs(progress, "gone", "waiting")];
  const more = counted(MORE, Math.max(0, links.length - NAMED_MOST));

  return [
    ...links.slice(0, NAMED_MOST).map((url) => shownUrl(url)),
    ...(more === null ? [] : [more]),
  ];
}

function reasonOf(ending: Readonly<Ending>): string | null {
  return ending.kind === "rejected"
    ? filled(REJECTED, { status: String(ending.status) })
    : STOP_REASONS[ending.kind];
}

export function endedNote(progress: Progress, ending: Readonly<Ending>): string | null {
  return joined(
    [
      reasonOf(ending),
      counted(REFUSED, sentAs(progress, "refused").length),
      counted(TOO_LONG, sentAs(progress, "too-long").length),
      counted(UNOPENED, sentAs(progress, "gone", "waiting").length),
      counted(NOT_YET, sentAs(progress, "unopened").length),
    ],
    " ",
  );
}
