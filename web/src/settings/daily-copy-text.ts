import {
  COPY_OVERDUE_MS,
  COPY_RETRY_MS,
  GOOD_COPIES_KEPT,
} from "../../../src/core/contract/daily-copy-contract.ts";
import type { CopyProblem, DailyCopy } from "../../../src/core/contract/daily-copy-contract.ts";
import { UNTITLED } from "../../../src/core/contract/reader-text.ts";
import { DAY_MS, HOUR_MS } from "../../../src/core/contract/time-units.ts";
import { filled } from "../base/filled.ts";
import { listedNames } from "../base/listed-names.ts";
import { plural } from "../base/plural.ts";
import { ageLabel } from "../base/saved-label.ts";
import { byteLabel } from "./export-text.ts";

export const DAILY_COPY_TEXT = {
  partTitle: "Daily copy",
  help: `Once a day, and after an update that changes the database, Threadsift puts an export in your bucket and keeps at least the last ${String(GOOD_COPIES_KEPT)}. An empty library isn’t copied. The copies aren’t encrypted, so keep the bucket private. To restore one, download it and upload it under Restore.`,
  loadFailed: "Couldn’t load the daily copy’s status. Reload the page.",
  guideLink: "Set up the daily copy",
} as const;

export const DAILY_COPY_GUIDE_URL =
  "https://github.com/KyaniteHQ/threadsift/blob/main/docs/guides/self-hosting.md#keep-a-daily-copy-in-a-bucket";

const NOT_SET_UP = "Not set up. Set {names}.";

const LAST_GOOD = "Last good copy: {when}, {size}";

const NO_GOOD = "No good copy yet. The first one starts by itself.";

const PROBLEM_TEXT = {
  refused: "The bucket refused the copy. Check the endpoint, the bucket name and both keys.",
  "not-restorable":
    "The copy wasn’t stored, because this instance couldn’t restore it. Start an export to see why.",
  incomplete:
    "The copy wasn’t stored, because a restore would leave out a saved text or image. Its file is missing or too large.",
  failed: `The last copy failed. Threadsift tries again after ${String(COPY_RETRY_MS / HOUR_MS)} hour. If it keeps failing, check the endpoint and the bucket name.`,
} as const satisfies Record<CopyProblem, string>;

const INCOMPLETE_ONE =
  "Paste the link of {names} again, or save its page again with the browser extension. If this message stays, delete the item.";

const INCOMPLETE_MANY =
  "Paste the links of {names} again, or save their pages again with the browser extension. If this message stays, delete the items it names.";

const OVERDUE = `The last good copy is more than ${String(COPY_OVERDUE_MS / DAY_MS)} days old. Start an export and download it until a new copy is made.`;

const NEVER_GOOD = `No good copy was stored in ${String(COPY_OVERDUE_MS / DAY_MS)} days. Start an export and download it until a copy is made.`;

const UNDELETED = "Old copies couldn’t be deleted. Check that the key may delete objects.";

export function dailyCopyLabel(view: DailyCopy, now: number): string {
  if (view.state === "not-set-up") return filled(NOT_SET_UP, { names: listedNames(view.missing) });

  return view.lastGood === null
    ? NO_GOOD
    : filled(LAST_GOOD, {
        when: ageLabel(view.lastGood.at, now),
        size: byteLabel(view.lastGood.bytes),
      });
}

function incompleteLabel(
  items: Extract<DailyCopy, { state: "set-up" }>["incompleteItems"],
): ReadonlyArray<string> {
  const names = listedNames(items.map(({ title }) => `“${title ?? UNTITLED}”`));

  return items.length === 0
    ? []
    : [plural(items.length, INCOMPLETE_ONE, INCOMPLETE_MANY, { names })];
}

export function dailyCopyProblems(view: DailyCopy | null): ReadonlyArray<string> {
  if (view?.state !== "set-up") return [];

  return [
    ...(view.problem === null ? [] : [PROBLEM_TEXT[view.problem]]),
    ...incompleteLabel(view.incompleteItems),
    ...(view.overdue ? [view.lastGood === null ? NEVER_GOOD : OVERDUE] : []),
    ...(view.undeleted ? [UNDELETED] : []),
  ];
}
