import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { CopyTrouble, LibraryNotice } from "../../../src/core/contract/notice-contract.ts";
import { settingPath } from "../base/address.ts";
import { filled } from "../base/filled.ts";
import { listedNames } from "../base/listed-names.ts";
import { plural } from "../base/plural.ts";
import { ageLabel } from "../base/saved-label.ts";
import { dailyCheckReason } from "../base/x-api-text.ts";
import { SERVICE_LINKS } from "./service-text.ts";

export const NOTICE_TEXT = {
  dismiss: "Dismiss",
  notDismissed: "Couldn’t dismiss the notice. Try again.",
} as const;

interface Line {
  readonly text: string;
  readonly link: Readonly<{ to: string; label: string }> | null;
}

const BACKUP = settingPath("backup");

const WORK_STOPPED =
  "Background work {stopped}, so new links aren’t read or sorted. Restart Threadsift. On Cloudflare, check the Worker’s cron trigger and queue.";

const KEYS = {
  "x-api": {
    text: "Threadsift can’t open your saved X API token. Save it again.",
    link: SERVICE_LINKS["x-api"],
  },
  "grok-bot": {
    text: "Threadsift can’t open your saved Grok Bot key. Save it again.",
    link: SERVICE_LINKS["grok-bot"],
  },
  github: {
    text: "Threadsift can’t open your saved GitHub token. Save it again.",
    link: { to: settingPath("github"), label: "Check GitHub" },
  },
} as const;

const PAID_MEANWHILE = " Until then, Auto reads X links through the paid X API.";

const COPY_TEXT: Readonly<Record<CopyTrouble, string>> = {
  "half-set-up": "The daily copy isn’t running, because some of its settings are missing.",
  refused: "Your bucket refuses the daily copy.",
  "not-restorable": "The daily copy wasn’t stored, because this instance couldn’t restore it.",
  incomplete:
    "The daily copy wasn’t stored, because the saved text or an image of an item is missing or too large to restore.",
  overdue: "No good daily copy was stored in the last 2 days.",
};

const SORTING_FAILED = {
  tidy: "The last 3 attempts to tidy topics and tags failed.",
  related_pick: "The last 3 attempts to find related items failed.",
} as const;

const NAMES_SHOWN = 5;

function named(names: ReadonlyArray<string>, one: string, more: string): ReadonlyArray<string> {
  const shown = names.length > NAMES_SHOWN + 1 ? names.slice(0, NAMES_SHOWN) : names;
  const count = names.length - shown.length;

  return [
    ...shown.map((name) => `${one} “${name}”`),
    ...(count === 0 ? [] : [filled(more, { count: String(count) })]),
  ];
}

function accessText(
  { signIns, passkeys, tokens, at }: Extract<LibraryNotice, { notice: "access" }>,
  now: number,
): string {
  const parts = [
    ...(signIns === 0 ? [] : [plural(signIns, "1 sign-in", "{count} sign-ins")]),
    ...named(passkeys, "the passkey", "{count} more passkeys"),
    ...named(tokens, "the agent token", "{count} more agent tokens"),
  ];

  return `New access to your library: ${listedNames(parts)}, the latest ${ageLabel(at, now)}. If this wasn’t you, change your owner key.`;
}

export function noticeLineOf(shown: LibraryNotice, now: number): Line {
  switch (shown.notice) {
    case "work-stopped":
      return {
        text: filled(WORK_STOPPED, {
          stopped: shown.since === null ? "has stopped" : `stopped ${ageLabel(shown.since, now)}`,
        }),
        link: null,
      };
    case "key": {
      const { text, link } = KEYS[shown.key];

      return { text: shown.paid ? `${text}${PAID_MEANWHILE}` : text, link };
    }
    case "daily-copy":
      return {
        text: COPY_TEXT[shown.trouble],
        link: { to: BACKUP, label: "Check the daily copy" },
      };
    case "x-check":
      return {
        text: [
          "The daily check for posts deleted on X failed.",
          ...(shown.reason === null ? [] : [dailyCheckReason(shown.reason, shown)]),
        ].join(" "),
        link: SERVICE_LINKS["x-api"],
      };
    case "text-lost":
      return {
        text:
          shown.title === null
            ? "The saved text of an item is missing from storage."
            : `The saved text of “${shown.title}” is missing from storage.`,
        link: { to: itemPath(shown.id), label: "Open the item" },
      };
    case "tidy":
    case "related_pick":
      return {
        text: SORTING_FAILED[shown.notice],
        link: SERVICE_LINKS.provider,
      };
    case "bookmarks":
      return {
        text: `Your X bookmarks were last imported ${ageLabel(shown.at, now)}.`,
        link: { to: settingPath("threadsift-bot"), label: "Check the Threadsift bot" },
      };
    case "x-removed":
      return {
        text: plural(
          shown.posts,
          "The daily check removed 1 post that X no longer shows.",
          "The daily check removed {count} posts that X no longer shows.",
        ),
        link: null,
      };
    case "copy-gone":
      return {
        text: `A daily copy was gone from your bucket ${ageLabel(shown.at, now)}. Threadsift makes a new one, unless your library is empty.`,
        link: { to: BACKUP, label: "Check the daily copy" },
      };
    case "access":
      return {
        text: accessText(shown, now),
        link: { to: settingPath("owner-key"), label: "Check the owner key" },
      };
    case "no-copy":
      return {
        text: "Your library has no daily copy, so a lost disk or account loses it.",
        link: { to: BACKUP, label: "Set up the daily copy" },
      };
    default:
      return shown satisfies never;
  }
}
