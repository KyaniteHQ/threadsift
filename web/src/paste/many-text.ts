import { groupedNumber } from "../../../src/core/contract/format.ts";
import { filled } from "../base/filled.ts";
import { plural } from "../base/plural.ts";
import type { Ending, Progress } from "./batch-run.ts";

const SAVING = "Saving {count} links…";
export const STOPPING = "Stopping after the links that are being saved now…";
const HANDLED = "{done} of {total} links sent";
const STOPPED = "Stopped after {done} of {total} links";

const SAVED = "{count} saved";
const KNOWN = "{count} already here";
const NOTHING_SAVED = "Nothing saved";

const UNOPENED = "{count} couldn’t be opened. Waiting links in the library shows why.";

const REFUSED_ONE = "{count} has an address that isn’t reachable from the public internet.";
const REFUSED_MANY = "{count} have addresses that aren’t reachable from the public internet.";

const EARLIER_ONE = "{count} link was sent earlier and isn’t counted here.";
const EARLIER_MANY = "{count} links were sent earlier and aren’t counted here.";

const REJECTED = "Threadsift refused the next links (HTTP {status}).";

const STOP_REASONS = {
  finished: null,
  stopped: null,
  network: "Couldn’t reach Threadsift.",
  unconfirmed: "Threadsift didn’t answer in time.",
  restoring:
    "Nothing can be added during a restore. Wait for it to finish, or cancel it under Backup in Settings.",
} as const satisfies Readonly<Record<Exclude<Ending["kind"], "rejected">, string | null>>;

const counted = (template: string, count: number): string | null =>
  count === 0 ? null : filled(template, { count: groupedNumber(count) });

const countedPlural = (count: number, one: string, many: string): string | null =>
  count === 0 ? null : plural(count, one, many);

export const joined = (parts: ReadonlyArray<string | null>, separator: string): string | null =>
  parts.filter(Boolean).join(separator) || null;

export const savingTitle = (total: number): string =>
  filled(SAVING, { count: groupedNumber(total) });

const placeOf = (template: string, done: number, total: number): string =>
  filled(template, { done: groupedNumber(done), total: groupedNumber(total) });

export const progressNote = (done: number, total: number): string => placeOf(HANDLED, done, total);

export function endedTitle(
  { done, counts }: Progress,
  ending: Readonly<Ending>,
  total: number,
): string {
  if (ending.kind !== "finished") return placeOf(STOPPED, done, total);

  return (
    joined([counted(SAVED, counts.added), counted(KNOWN, counts.known)], ", ") ?? NOTHING_SAVED
  );
}

function reasonOf(ending: Readonly<Ending>): string | null {
  return ending.kind === "rejected"
    ? filled(REJECTED, { status: String(ending.status) })
    : STOP_REASONS[ending.kind];
}

export function endedNote({ counts, uncounted }: Progress, ending: Readonly<Ending>) {
  return joined(
    [
      reasonOf(ending),
      counted(UNOPENED, counts.unopened),
      countedPlural(counts.refused, REFUSED_ONE, REFUSED_MANY),
      countedPlural(uncounted, EARLIER_ONE, EARLIER_MANY),
    ],
    " ",
  );
}
