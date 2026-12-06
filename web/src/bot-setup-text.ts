import type { GrokBotTaskResult, SetupRoutine } from "../../src/core/contract/grok-bot-contract.ts";
import { AI_TEXT } from "./ai-text.ts";

const TASK_RESULTS = {
  ok: "The Grok Bot answered the test task.",
  "wrong-key":
    "The Grok Bot rejected the test task. The webhook address or key may be wrong. Copy both from threadsift-webhook and save again.",
  unreachable:
    "The Grok Bot didn’t answer the webhook. Check the webhook address and the network connection.",
  timeout:
    "The Grok Bot took the test task but sent no answer within 60 seconds. Check the bot’s chat and the instance address saved in the bot, then try again.",
  refused:
    "Threadsift won’t send to the saved address. It must be a public https address. Save another.",
  busy: "The Grok Bot already has 10 tasks waiting. Try again later.",
  "bad-answer":
    "The Grok Bot sent an answer Threadsift couldn’t read. Check the bot’s chat and try again.",
} as const;

export const BOT_SETUP_TEXT = {
  pageTitle: "Bot setup",
  menuEntry: "Bot setup",
  pageIntro: "These 4 steps connect the Threadsift bot to this instance.",
  step1Title: "Add the Threadsift bot",
  step1Body:
    'Open the template in Grok Bot, add the bot and say "set up threadsift" in chat. It asks step by step for this instance’s address and an agent token, checks the connection, proposes an allow rule for its script and asks whether to turn on X bookmark sync.',
  routinesLead: "Setup in chat creates these 2 routines in the Threadsift bot.",
  templateLabel: "Template address",
  templateOpen: "Open the template",
  step2Title: "Copy the address and create a token",
  step2Body:
    "Enter this instance’s address when the bot asks in chat and on its secret card. The token shows once. Paste it into the bot’s secret card and don’t send it in chat.",
  addressLabel: "Instance address",
  addressHelp: "The bot runs in Grok’s cloud, so this must be a public https address.",
  makeToken: "Create token",
  makingToken: "Creating…",
  tokenName: "Threadsift bot",
  tokenHelp: 'Makes an agent token named "Threadsift bot" with the Read and Add scopes.',
  tokenFailed: "Couldn’t create the agent token. Try again.",
  step3Title: "Save the webhook",
  step3Body:
    "Once the bot is set up, select its name in the chat header, open threadsift-webhook in Routines and copy its webhook address and sender key. Paste both into the two fields and press Save. Threadsift keeps the key sealed on this instance and never shows it again. Saving sends nothing to the bot.",
  step4Title: "Send a test task",
  step4Body:
    "Threadsift sends one test task to the saved webhook and waits up to 60 seconds for the bot to read it, write a small answer and post it back. The test costs one run of the bot. A pass means the webhook, routine, bot’s skill and instance address all work.",
  sendTask: "Send test task",
  sendingTask: "Sending…",
  taskUnavailable: "Save a webhook address and key first.",
  taskRestoring:
    "Couldn’t send the test task because a restore holds the library. Try again once the restore has finished or been cancelled in Backup in Settings.",
  taskFailed:
    "Couldn’t finish the test. Threadsift doesn’t know whether the test task reached the Grok Bot. Try again.",
  settingsLink: "Open Bot setup",
  settingsLinkLead: "Connect the Threadsift bot to this instance in 4 steps.",
} as const;

export const ROUTINE_NOTES = {
  "threadsift-webhook":
    "Wakes the bot when this instance sends a task. Step 3 uses this routine’s webhook address and sender key.",
  "threadsift-bookmarks":
    "Imports your new X bookmarks every 3 hours. It starts paused, and the bot asks whether to turn it on.",
} as const satisfies Record<SetupRoutine, string>;

export const TASK_RESULT_TEXT = {
  ...TASK_RESULTS,
  "not-configured": BOT_SETUP_TEXT.taskUnavailable,
  "secret-missing": AI_TEXT["secret-missing"],
} as const satisfies Record<GrokBotTaskResult, string>;
