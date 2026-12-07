import {
  GROK_BOT_IN_FLIGHT,
  type GrokBotTaskResult,
  type SetupRoutine,
  VERIFY_WAIT_MS,
} from "../../src/core/contract/grok-bot-contract.ts";
import { SECOND_MS } from "../../src/core/contract/time-units.ts";
import { AI_TEXT } from "./ai-text.ts";
import { filled } from "./filled.ts";
import { GROK_BOT_TEXT } from "./grok-bot-text.ts";

const WAIT = { seconds: String(VERIFY_WAIT_MS / SECOND_MS), cap: String(GROK_BOT_IN_FLIGHT) };

export const BOT_SETUP_TEXT = {
  pageIntro: "Connect the Threadsift bot to this Instance in 4 steps.",
  step1Title: "Add the Threadsift bot",
  step1Body:
    'Open the template in Grok Bot, add the bot, and say "set up threadsift" in its chat. The bot asks for what it needs one step at a time, so you need no other document.',
  routinesLead: "The bot’s setup in chat creates both routines because the template carries none.",
  templateLabel: "Template address",
  templateOpen: "Open the template",
  step2Title: "Give the bot the address and a token",
  step2Body:
    "When the bot asks, enter this Instance’s address in chat, then on its first secret card. Press Create token here and paste the token into the second secret card. The token shows once and never goes in the chat.",
  addressLabel: "Instance address",
  addressHelp:
    "The bot runs in Grok’s cloud and needs a public https address. If you reach this Instance at another public https address, enter that one in chat.",
  addressUnset:
    "THREADSIFT_PUBLIC_ORIGIN isn’t set. The bot runs in Grok’s cloud, so it can reach this Instance only on the public internet. In this Instance’s configuration, set THREADSIFT_PUBLIC_ORIGIN to its public https address, then restart the Instance.",
  addressUnusable:
    "THREADSIFT_PUBLIC_ORIGIN is set to an address the bot can’t use. The bot runs in Grok’s cloud and needs https with a public name or public IPv4 address. An http, local, private or IPv6 address won’t work. Change the setting in this Instance’s configuration, then restart the Instance.",
  createToken: "Create token",
  creatingToken: "Creating…",
  tokenName: "Threadsift bot",
  tokenHelp: 'The token is named "Threadsift bot" and has the Read and Add scopes.',
  tokenFailed: "Couldn’t create the token. Nothing was created. Try again.",
  tokenUncertain:
    'Couldn’t confirm whether the token was created. It may exist in Agent tokens in Settings, but its value wasn’t shown and can’t be shown again. Revoke any "Threadsift bot" token you didn’t copy, then create a new one.',
  tokenListLink: "Open Agent tokens",
  step3Title: "Save the webhook",
  step3Body:
    "Once the bot creates threadsift-webhook, paste its webhook address and sender key from Routines. Threadsift keeps the key sealed on this Instance and never shows it again. Saving sends nothing to the bot. If you save a different address or key later, the earlier test result no longer counts, so send a new test.",
  step4Title: "Send a test task",
  step4Body: filled(
    "The test sends one task through the saved webhook and costs one run of the bot. Threadsift waits up to {seconds} seconds for the bot to post a small answer. A pass means the webhook, routine, bot’s skill and Instance address in the bot all work. Then return to the bot’s chat.",
    WAIT,
  ),
  sendTask: "Send test task",
  sendingTask: "Sending…",
  taskRestoring:
    "The test task can’t be sent while a Restore of the library is running. Finish or cancel the Restore in the Backup section of Settings, then try again.",
  taskFailed:
    "Couldn’t finish the test. Threadsift doesn’t know whether the bot got the task. Try again.",
} as const;

export const ROUTINE_NOTES = {
  "threadsift-webhook":
    "Wakes the bot when this Instance sends it a task. Step 3 uses its webhook address and sender key.",
  "threadsift-bookmarks":
    "Syncs your new X bookmarks into the library every 3 hours. Starts paused, so nothing syncs until you say yes.",
} as const satisfies Record<SetupRoutine, string>;

export const TASK_RESULT_TEXT = {
  ok: "The bot answered the test task. Return to the bot’s chat to finish setup.",
  "wrong-key":
    "The bot rejected the webhook address or sender key. Copy both from threadsift-webhook under Routines, save in step 3 and try again.",
  unreachable:
    "The bot didn’t answer the webhook. Check the address in step 3 and the network connection.",
  "send-timeout":
    "Sending the task to the webhook ran out of time before the bot took it. Check the address in step 3 or try again.",
  timeout: filled(
    "The bot took the task, but posted no answer within {seconds} seconds. Check the bot’s chat, the Instance address and the agent token, then try again.",
    WAIT,
  ),
  refused:
    "Threadsift won’t send to the saved address. It must be a public https address. Save a new one.",
  busy: filled(
    "The bot already has {cap} tasks waiting, so Threadsift sent none. Try again later.",
    WAIT,
  ),
  "bot-error":
    "The bot took the task and reported an error instead of an answer. Check the bot in Grok Bot, then try again.",
  "bad-answer":
    "The bot posted an answer Threadsift couldn’t read as the requested digest and didn’t correct it. Check the bot in Grok Bot and try again.",
  "not-configured": GROK_BOT_TEXT.resultNotConfigured,
  "secret-missing": AI_TEXT["secret-missing"],
} as const satisfies Record<GrokBotTaskResult, string>;
