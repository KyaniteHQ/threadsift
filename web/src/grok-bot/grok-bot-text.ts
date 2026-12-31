import { groupedNumber } from "../../../src/core/contract/format.ts";
import { GROK_BOT_IN_USE } from "../../../src/core/contract/grok-bot-contract.ts";
import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { SECRET_INPUT_MAX } from "../../../src/core/contract/secret-input.ts";
import { SECRET_KEY_MISSING } from "../base/settings-text.ts";

export const GROK_BOT_TEXT = {
  help: "When X posts allows it, Threadsift sends pasted X links to Grok Bot for their post text, replies and digest. You can also choose Grok Bot under AI to run every AI task.",
  addressLabel: "Webhook address",
  addressHelp:
    "Copy it from the routine’s panel in Grok. Use a public HTTPS address, and keep it private because it reaches the bot.",
  addressPlaceholder: "https://…",
  keyLabel: "Routine key",
  keyHelp:
    "The key takes ASCII letters, digits and punctuation only. Threadsift stores it encrypted on this instance, sends it only to the saved address and never shows it again.",
  keyNewAddress: "Enter the key again for the new address.",
  keySaved: "A key is saved. Leave this empty to keep it.",
  stateUnreadable:
    "This instance can’t open the saved key. Save the address again with a new key, or remove the bot.",
  save: "Save",
  saving: "Saving…",
  saved: "Grok Bot saved",
  remove: "Remove",
  removing: "Removing…",
  removed: "Grok Bot removed",
  removeInUse: GROK_BOT_IN_USE,
  invalidAddress: "Enter a public HTTPS address with no username, password, query or fragment.",
  invalidKey: `Enter at most ${groupedNumber(SECRET_INPUT_MAX)} characters: ASCII letters, digits and punctuation, with no spaces or line breaks.`,
  keyNeeded: "Enter a key to save this address.",
  notConfigured: "Save an address and key first.",
  loadFailed: "Couldn’t load the Grok Bot settings. Reload the page.",
  saveFailed:
    "Couldn’t confirm whether Grok Bot was saved. Reload the page to check, or try again.",
  removeFailed:
    "Couldn’t confirm whether Grok Bot was removed. Reload the page to check, or try again.",
} as const;

export const KEY_REASONS = {
  none: GROK_BOT_TEXT.notConfigured,
  saved: null,
  unreadable: GROK_BOT_TEXT.stateUnreadable,
  "no-sealing-key": SECRET_KEY_MISSING,
} as const satisfies Record<GrokBotView["key"], string | null>;
