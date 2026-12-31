import type { XReadNote } from "../../../src/core/contract/x-read-note.ts";
import type { XBotState, XReaderChoice } from "../../../src/core/contract/x-settings-contract.ts";
import { X_API_NOTICES, X_API_TEXT } from "./x-api-text.ts";

export const X_TEXT = {
  help: "The chosen reader fetches each pasted X post link. The item shows the post and its replies. Links to X profiles and other X pages stay link-only items.",
  readerLabel: "Read X links with",
  botState: "Grok Bot: {state}.",
  failed:
    "Couldn’t confirm whether the setting was saved. Check the reader shown here, or try again.",
  loadFailed: "Couldn’t load these settings. Reload the page.",
} as const;

export const READER_LABELS = {
  auto: "Auto",
  "grok-bot": "Grok Bot",
  "x-api": X_API_TEXT.paidLabel,
} as const satisfies Readonly<Record<XReaderChoice, string>>;

export const READER_HELP = {
  "grok-bot": "Only Grok Bot reads X links. If it’s unavailable, an X item stays link-only.",
  "x-api": X_API_TEXT.apiOnly,
} as const satisfies Readonly<Record<Exclude<XReaderChoice, "auto">, string>>;

export const BOT_STATES = {
  ready: "ready",
  "not-configured": "not set up",
  "secret-missing": "key can’t be opened",
  unreadable: "key can’t be opened",
  refused: "address not allowed",
} as const satisfies Readonly<Record<XBotState, string>>;

export const X_COPY_RESULT = {
  link: "Only the link was saved.",
  kept: "The saved copy is still available.",
} as const;

export const NO_X_READER = {
  bot: "Connect your Grok Bot",
  or: ", or ",
  api: "add an official X API key",
  why: ", to read and sort X posts.",
} as const;

const NO_X_READER_LINE = Object.values(NO_X_READER).join("");

export type XNoticeKey = XReadNote | "x-unreadable" | "x-kept";

export const X_NOTICES: Readonly<Record<XNoticeKey, string>> = {
  "bot-not-set-up": NO_X_READER_LINE,
  "bot-key-unopened":
    "Threadsift can’t open your Grok Bot’s saved key. Save it again under Grok Bot in Settings.",
  "bot-address-refused":
    "Your Grok Bot’s saved address isn’t a public HTTPS address. Change it under Grok Bot in Settings.",
  "bot-timed-out": "Your Grok Bot doesn’t answer.",
  "bot-failed": "Your Grok Bot doesn’t answer.",
  "bot-unavailable": "Grok Bot said it can’t read this X post.",
  "api-not-set-up": NO_X_READER_LINE,
  ...X_API_NOTICES,
  "x-unconfirmed":
    "Threadsift couldn’t check this post on X, or the fetched post didn’t match what X shows.",
  "x-answer-refused":
    "Couldn’t read this X post. Grok Bot’s answer was for another post or didn’t pass Threadsift’s checks.",
  "x-fewer-replies":
    "Reading this X post again found fewer replies, so Threadsift kept the saved copy.",
  "x-post-absent": "X doesn’t show this post. It may have been deleted or may not exist.",
  "x-unreadable": "This post couldn’t be read.",
  "x-kept": "This post couldn’t be read, so the saved copy was kept.",
};

const TRIED_DAILY: ReadonlySet<string> = new Set<XReadNote>([
  "bot-timed-out",
  "bot-failed",
  "api-key-rejected",
  "api-not-enrolled",
  "api-ip-blocked",
  "api-out-of-credits",
  "api-unreachable",
]);

export function dailyNote(cause: string | null): string | null {
  return cause !== null && TRIED_DAILY.has(cause) ? "Threadsift tries again every day." : null;
}
