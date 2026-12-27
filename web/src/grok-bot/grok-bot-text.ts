import { groupedNumber } from "../../../src/core/contract/format.ts";
import { GROK_BOT_IN_USE } from "../../../src/core/contract/grok-bot-contract.ts";
import type { GrokBotResult } from "../../../src/core/contract/grok-bot-contract.ts";
import { HOP_DEADLINE_MS } from "../../../src/core/contract/request-waits.ts";
import { SECRET_INPUT_MAX } from "../../../src/core/contract/secret-input.ts";
import { SECOND_MS } from "../../../src/core/contract/time-units.ts";
import { SECRET_KEY_MISSING } from "../base/settings-text.ts";

export const GROK_BOT_TEXT = {
  help: "When X posts allows it, Threadsift sends pasted X links to Grok Bot for their post text, replies and digest. You can also choose Grok Bot under AI Provider to run every AI task.",
  settingsLink: "Open Bot setup",
  addressLabel: "Webhook address",
  addressHelp:
    "Copy it from the routine’s panel in Grok. Use a public HTTPS address, and keep it private because it reaches the bot.",
  addressPlaceholder: "https://…",
  keyLabel: "Routine key",
  keyHelp:
    "The key takes ASCII letters, digits and punctuation only. Threadsift stores it encrypted on this instance, sends it only to the saved address and never shows it again.",
  keyNewAddress: "Enter the key again for the new address.",
  stateNone: "Grok Bot isn’t set up on this instance.",
  stateSaved: "A Grok Bot address and key are saved on this instance.",
  stateUnreadable:
    "This instance can’t open the saved key. Save the address again with a new key, or remove the bot.",
  save: "Save",
  saving: "Saving…",
  saved: "Grok Bot saved",
  test: "Test",
  testing: "Testing…",
  testCost:
    "Sends a ping with no library data to the saved address. It wakes the routine and uses one bot run.",
  remove: "Remove",
  removing: "Removing…",
  removed: "Grok Bot removed",
  removeNothing: "Nothing is saved.",
  removeInUse: GROK_BOT_IN_USE,
  invalidAddress: "Enter a public HTTPS address with no username, password, query or fragment.",
  invalidKey: `Enter at most ${groupedNumber(SECRET_INPUT_MAX)} characters: ASCII letters, digits and punctuation, with no spaces or line breaks.`,
  keyNeeded: "Enter a key to save this address.",
  resultOk: "Grok Bot answered, and its routine woke.",
  resultWrongKey:
    "Grok Bot rejected the ping. The key or address may be wrong. Copy both from the routine’s panel and save again.",
  resultNotFound: "Grok Bot has no routine at that address. Check the address and save again.",
  resultBotError: "Grok Bot answered with an error. Try again later.",
  resultUnreachable: "Grok Bot didn’t answer. Check the address and the network connection.",
  resultTimeout: `Grok Bot didn’t answer within ${String(HOP_DEADLINE_MS / SECOND_MS)} seconds. Try again.`,
  resultRefused:
    "Threadsift won’t send to this address. It must be a public HTTPS address. Save a different one.",
  resultNotConfigured: "Save an address and key first.",
  loadFailed: "Couldn’t load the Grok Bot settings. Reload the page.",
  saveFailed:
    "Couldn’t confirm whether Grok Bot was saved. Reload the page to check, or try again.",
  testFailed:
    "Couldn’t finish the test. Threadsift doesn’t know whether a ping reached Grok Bot. Try again.",
  removeFailed:
    "Couldn’t confirm whether Grok Bot was removed. Reload the page to check, or try again.",
} as const;

export const KEY_STATES = {
  none: GROK_BOT_TEXT.stateNone,
  saved: GROK_BOT_TEXT.stateSaved,
  unreadable: GROK_BOT_TEXT.stateUnreadable,
  "no-sealing-key": SECRET_KEY_MISSING,
} as const;

export const RESULT_TEXT = {
  ok: GROK_BOT_TEXT.resultOk,
  "wrong-key": GROK_BOT_TEXT.resultWrongKey,
  "not-found": GROK_BOT_TEXT.resultNotFound,
  "bot-error": GROK_BOT_TEXT.resultBotError,
  unreachable: GROK_BOT_TEXT.resultUnreachable,
  timeout: GROK_BOT_TEXT.resultTimeout,
  refused: GROK_BOT_TEXT.resultRefused,
  "not-configured": GROK_BOT_TEXT.resultNotConfigured,
  "secret-missing": SECRET_KEY_MISSING,
  unreadable: GROK_BOT_TEXT.stateUnreadable,
} as const satisfies Record<GrokBotResult, string>;
