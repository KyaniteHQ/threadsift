import { BOT_TOKEN_NAME } from "../../src/core/contract/bot-install-contract.ts";
import {
  GROK_BOT_IN_FLIGHT,
  SETUP_ROUTINES,
  VERIFY_WAIT_MS,
} from "../../src/core/contract/grok-bot-contract.ts";
import type { GrokBotTaskResult, SetupRoutine } from "../../src/core/contract/grok-bot-contract.ts";
import { SECOND_MS } from "../../src/core/contract/time-units.ts";
import { AI_TEXT } from "./ai-text.ts";
import { filled } from "./filled.ts";
import { GROK_BOT_TEXT } from "./grok-bot-text.ts";

const APPLY = "recreate the container or deploy the Worker";

const WAIT = { seconds: String(VERIFY_WAIT_MS / SECOND_MS), cap: String(GROK_BOT_IN_FLIGHT) };

const ROUTINE_NOTES = {
  "threadsift-webhook": "Wakes the bot when this instance sends it a task.",
  "threadsift-bookmarks":
    "Syncs your new X bookmarks every 3 hours. It starts paused until you turn it on.",
} as const satisfies Record<SetupRoutine, string>;

const ROUTINES_HELP = `Setup in chat creates two routines. ${SETUP_ROUTINES.map(
  (name) => `${name}: ${ROUTINE_NOTES[name]}`,
).join(" ")}`;

export const BOT_SETUP_TEXT = {
  loading: "Loading Bot setup…",
  step1Title: "Add the Threadsift bot",
  step1Body: "Add the bot from its template, then say “set up threadsift” in its chat.",
  step1Help: ROUTINES_HELP,
  templateLabel: "Template address",
  templateOpen: "Open the template",
  step2Title: "Give the bot the address and a token",
  step2Help:
    "Enter this address in the bot’s chat, and again in its first secret card. Paste the token into the second secret card, never in chat.",
  addressLabel: "Instance address",
  addressHelp: `The bot runs in Grok’s cloud and needs a public HTTPS address. To use another address, change THREADSIFT_PUBLIC_ORIGIN in this instance’s configuration, then ${APPLY}.`,
  addressUnset: `THREADSIFT_PUBLIC_ORIGIN isn’t set. Because the bot runs in Grok’s cloud, it needs a public HTTPS address. Set THREADSIFT_PUBLIC_ORIGIN in this instance’s configuration, then ${APPLY}.`,
  addressUnusable: `The bot can’t use THREADSIFT_PUBLIC_ORIGIN as set. It needs an HTTPS address with a public domain or public IPv4 address; HTTP, local, private and IPv6 addresses don’t work. Update the setting in this instance’s configuration, then ${APPLY}.`,
  createToken: "Create token",
  creatingToken: "Creating…",
  tokenHelp: (read: boolean) =>
    `Creates a token named “${BOT_TOKEN_NAME}” with the ${read ? "Add and Read scopes" : "Add scope"}. Only the newest token made here can report the bot’s version to this instance. The earlier token keeps working for everything else until you revoke it.`,
  tokenRead: "Let the bot read the library",
  tokenReadHelp:
    "The bot needs this to search and to sync X bookmarks. Anyone who gets the token can then read every item.",
  tokenFailed: "Couldn’t create the token. Nothing was created. Try again.",
  tokenUncertain:
    "Couldn’t confirm whether the token was created. If a “Threadsift bot” token appears under Agent tokens in Settings, revoke it because its value can’t be shown again, then create a new one.",
  tokenListLink: "Open Agent tokens",
  step3Title: "Save the webhook",
  step3Help:
    "Copy both values from threadsift-webhook under Routines in Grok, after the bot creates it. Saving sends nothing to the bot. A new address or key clears the last test result.",
  step4Title: "Send a test task",
  step4Help: filled(
    "A test uses one bot run. Threadsift waits up to {seconds} seconds for an answer. A pass confirms that the webhook, routine, bot skill and instance address all work. Return to the bot’s chat afterward.",
    WAIT,
  ),
  sendTask: "Send test task",
  sendingTask: "Sending…",
  taskRestoring:
    "Can’t send a test task during a restore. Try again after the restore finishes, or cancel it under Backup in Settings.",
  taskFailed:
    "Couldn’t finish the test. Threadsift doesn’t know whether the bot got the task. Try again.",
} as const;

export const TASK_RESULT_TEXT = {
  ok: "The bot answered the test task. Return to the bot’s chat to finish setup.",
  "wrong-key":
    "The bot rejected the webhook address or sender key. Copy both from threadsift-webhook under Routines, save in step 3 and try again.",
  unreachable:
    "The bot didn’t answer the webhook. Check the address in step 3 and the network connection.",
  "send-timeout":
    "Sending the task to the webhook ran out of time before the bot took it. Check the address in step 3 or try again.",
  timeout: filled(
    "The bot took the task, but posted no answer within {seconds} seconds. Check the bot’s chat, the instance address and the agent token, then try again.",
    WAIT,
  ),
  refused:
    "Threadsift won’t send to the saved address. It must be a public HTTPS address. Save a new one.",
  busy: filled(
    "The bot already has {cap} tasks waiting, so Threadsift sent none. Try again later.",
    WAIT,
  ),
  "bot-error":
    "The bot took the task and reported an error instead of an answer. Check the bot in Grok Bot, then try again.",
  "bad-answer":
    "The bot’s answer wasn’t a readable digest, and it didn’t correct it. Check the bot in Grok Bot, then try again.",
  "not-configured": GROK_BOT_TEXT.resultNotConfigured,
  "secret-missing": AI_TEXT["secret-missing"],
} as const satisfies Record<GrokBotTaskResult, string>;
