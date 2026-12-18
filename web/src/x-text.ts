import type { XReadNote } from "../../src/core/contract/x-read-note.ts";
import type { XBotState, XReaderChoice } from "../../src/core/contract/x-settings-contract.ts";
import { X_API_NOTICES, X_API_TEXT } from "./x-api-text.ts";

export const X_TEXT = {
  sectionTitle: "X posts",
  intro:
    "The chosen reader fetches each pasted X post link. The item shows the post and its replies like a Reddit thread. Links to X profiles and other X pages stay link-only items.",
  readerLabel: "Read X links with",
  botLabel: "Grok Bot",
  failed: "Couldn’t save the setting. Try again.",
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
  "secret-missing": "key can’t be read",
  unreadable: "key can’t be read",
  refused: "address not allowed",
} as const satisfies Readonly<Record<XBotState, string>>;

export const X_COPY_RESULT = {
  link: "Only the link was saved.",
  kept: "The earlier copy is still available.",
} as const;

export type XNoticeKey = XReadNote | "x-unreadable" | "x-kept";

export const X_NOTICES: Readonly<Record<XNoticeKey, string>> = {
  "bot-not-set-up":
    "Couldn’t read this X post because no Grok Bot is set up. Set up the bot under Grok Bot in Settings, or change the reader under X posts, then paste the link again.",
  "bot-key-unopened":
    "Couldn’t read this X post because the Grok Bot’s saved key can’t be opened. Save the address with a new key under Grok Bot in Settings, or change the reader under X posts, then paste the link again.",
  "bot-address-refused":
    "Couldn’t read this X post because the Grok Bot’s saved address isn’t a public HTTPS address. Change it under Grok Bot in Settings, or change the reader under X posts, then paste the link again.",
  "bot-timed-out": "The Grok Bot timed out while reading this X post.",
  "bot-failed":
    "Couldn’t read this X post through Grok Bot. Run Test under Grok Bot in Settings, then paste the link again.",
  "bot-unavailable": "The Grok Bot said it can’t read this X post.",
  ...X_API_NOTICES,
  "x-unconfirmed":
    "Threadsift couldn’t check this post on X, or the fetched post didn’t match what X shows.",
  "x-answer-refused":
    "Couldn’t read this X post. The Grok Bot’s answer was for another post, or a thread that failed Threadsift’s checks.",
  "x-fewer-replies":
    "Reading this X post again found fewer replies, so Threadsift kept the saved copy.",
  "x-post-absent": "X doesn’t show this post. It may have been deleted or may not exist.",
  "x-unreadable": "This post couldn’t be read.",
  "x-kept": "This post couldn’t be read, so the saved copy was kept.",
};
