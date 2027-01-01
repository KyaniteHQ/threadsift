import { SETTINGS_CHANGED } from "../../../src/core/contract/ai-contract.ts";
import type { CliUnavailable } from "../../../src/core/contract/ai-settings-contract.ts";
import {
  GROK_BOT_FIRST,
  GROK_BOT_IN_FLIGHT,
  VERIFY_WAIT_MS,
} from "../../../src/core/contract/grok-bot-contract.ts";
import type { CliProvider, Provider } from "../../../src/core/contract/provider-families.ts";
import { SECOND_MS } from "../../../src/core/contract/time-units.ts";
import { filled } from "../base/filled.ts";
import { SECRET_KEY_MISSING } from "../base/settings-text.ts";

export const AI_TEXT = {
  "provider-busy": "The provider is busy or failing. Press Verify again later.",
  saveDigests:
    "Also makes digests for older items that have text but no digest. This can use up your plan’s limits or API credit.",
  help: "The saved provider makes a digest for each new item that has text. Verify makes a real digest from a short sample and adds no item.",
  provider: "Provider",
  claudeCode: "Claude Code in this container",
  codex: "Codex in this container",
  grokBot: "Grok Bot",
  grokBotFirst: GROK_BOT_FIRST,
  grokBotKeyUnreadable:
    "This instance can’t open the saved Grok Bot key. Save the address with a new key under Grok Bot in Settings first.",
  grokBotLink: "Grok Bot address and key",
  grokBotKey:
    "Grok Bot runs every AI task for the library. Threadsift uses the address and key saved under Grok Bot in Settings.",
  verifyingBot: "Waiting for Grok Bot…",
  botTimeout: `Grok Bot didn’t answer within ${String(VERIFY_WAIT_MS / SECOND_MS)} seconds. Check that its routine in Grok is on, then press Verify again.`,
  "wrong-key":
    "Grok Bot rejected the saved key or address. Check them with Test under Grok Bot in Settings, then press Verify again.",
  botUnreachable:
    "Couldn’t send the task to Grok Bot. It didn’t answer, returned an error or has no routine at that address. Press Test under Grok Bot in Settings, then press Verify again.",
  refused:
    "Threadsift rejected the saved Grok Bot address, so nothing was sent. Change it under Grok Bot in Settings to a public HTTPS address with no username, password, query or fragment.",
  recommendedModelHelp: "If you choose only an effort, Threadsift uses {model}.",
  "cli-not-started":
    "Couldn’t start the provider’s program. Check that it’s installed in this instance’s container and can run, then press Verify again.",
  onlyGrokBot:
    "On Cloudflare, Grok Bot is the only provider. Claude Code and Codex run only in a container install.",
  unavailableProviders: "Not available on this instance",
  claudeCodeMissing:
    "Claude Code isn’t available: the claude program isn’t on this instance’s PATH. Install it in the container, then restart the container.",
  codexMissing:
    "Codex isn’t available: the codex program isn’t on this instance’s PATH. Install it in the container, then restart the container.",
  codexHomeRefused:
    "Codex isn’t available: its home folder has content in AGENTS.md, AGENTS.override.md or skills. Remove it, then restart the container.",
  codexCatalogRefused:
    "Codex isn’t available: codex debug models --bundled returned no usable model catalog. Run it in the container to see why, then restart the container.",
  cliChoice: "Model and effort",
  customMissing: "Choose a model or an effort.",
  recommendationFallback:
    "The installed CLI doesn’t support the recommended model and effort yet, so the CLI uses its own defaults.",
  cliChoices: {
    recommended: {
      label: "Recommended ({model})",
      help: "Threadsift uses {model} with {effort} effort.",
    },
    "cli-defaults": {
      label: "CLI defaults",
      help: "The CLI chooses the model and effort.",
    },
    custom: {
      label: "Custom",
      help: "Choose a model, an effort or both.",
    },
  },
  language: {
    label: "Language of titles and key points",
    help: "Applies to items digested from now on. Posts that Grok Bot saves itself keep the language its skill chooses.",
    saving: "Saving…",
    failed:
      "Couldn’t confirm whether the language was saved. Reload the page to check, or try again.",
    restoring:
      "Couldn’t save the language during a restore. Choose it again after it finishes, or cancel it under Backup in Settings.",
  },
  model: "Model",
  effort: "Effort",
  effortHelp: "If you choose only a model, the CLI uses that model’s default effort.",
  modelsFromDocs:
    "These names come from the provider’s documentation, not from the provider. Choose Other… to enter another name.",
  otherModel: "Other…",
  otherModelLabel: "Model name",
  defaultModel: "CLI default",
  unsetModel: "Default (uses {model})",
  defaultEffort: "Model default",
  invalidEffort:
    "This model rejected that effort level. Accepted levels: {levels}. Enter one or clear Effort, then save again.",
  "invalid-effort": "This model doesn’t accept effort levels. Clear Effort and save again.",
  save: "Save",
  saving: "Saving…",
  saved: "Settings saved",
  verify: "Verify",
  verifying: "Verifying…",
  verified: "Digest received",
  verifiedBy: "Digest received from {model}",
  loadFailed: "Couldn’t load the AI settings. Reload the page.",
  saveFailed:
    "Couldn’t confirm whether the provider settings were saved. Reload the page to check, or try again.",
  saveRestoring:
    "Couldn’t save provider settings during a restore. Press Save again after it finishes, or cancel it under Backup in Settings.",
  verifyFailed: "Couldn’t verify the provider. Try again.",
  verifyRestoring:
    "Couldn’t verify the provider during a restore. Press Verify again after it finishes, or cancel it under Backup in Settings.",
  "secret-missing": SECRET_KEY_MISSING,
  "model-not-found": "The provider doesn’t recognize this model. Check it and save again.",
  "no-json":
    "The provider didn’t return a valid digest. Choose a model that supports structured JSON output and save again.",
  declined:
    "The provider’s content filter blocked the digest. Choose another model or provider and save again.",
  unreachable: "Couldn’t reach the provider. Check the container’s network connection.",
  timeout: "The provider took too long to answer. Press Verify again.",
  "not-configured": "Save a provider first.",
  "signed-out": "The provider isn’t signed in.",
  "bot-error":
    "Grok Bot took the task but reported an error. Check the bot in Grok, then press Verify again.",
  "bot-busy": `Grok Bot already has ${String(GROK_BOT_IN_FLIGHT)} tasks waiting, so Threadsift sent none. Press Verify again later.`,
  [SETTINGS_CHANGED]: "Grok Bot’s settings changed during the test. Press Verify again.",
  "provider-unavailable":
    "This provider isn’t available on this instance. Choose another provider.",
} as const;

export const PROVIDER_NAMES = {
  "claude-code": AI_TEXT.claudeCode,
  codex: AI_TEXT.codex,
  "grok-bot": AI_TEXT.grokBot,
} as const satisfies Record<Provider, string>;

export const CLI_TEXT = {
  "claude-code": {
    signIn: "Claude Code uses its own sign-in in this container.",
    modelHelp: "If you choose only an effort, Claude Code picks the model.",
    catalogHelp:
      "After a Claude Code update, a listed name can run a newer model. To stay on one version, choose Other… and enter its full name.",
    signedOut:
      "Claude Code isn’t signed in. Run {command} in this instance’s container, then reload this page.",
    signInCommand: "claude auth login",
    rejected:
      "Claude Code rejected its sign-in, or your API key ran out of credit or reached its spending limit. If you use an API key, add credit or raise the limit in the Claude Console. Or replace the value of ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN, or with neither set run {command} in the container. Then press Verify again.",
  },
  codex: {
    signIn: "Codex uses its own sign-in in this container.",
    modelHelp:
      "If you choose only an effort, Threadsift uses the first visible model in Codex’s bundled catalog.",
    catalogHelp: "Codex runs only models listed by codex debug models --bundled.",
    signedOut:
      "Codex isn’t signed in. Run {command} in this instance’s container, then reload this page.",
    signInCommand: "codex login --device-auth",
    rejected:
      "Codex rejected its sign-in. Run {command} in the container, then press Verify again.",
  },
} as const;

export function signedOutParts(provider: CliProvider) {
  const { signedOut, signInCommand } = CLI_TEXT[provider];
  const [before = "", after = ""] = signedOut.split("{command}");

  return { before, command: signInCommand, after };
}

export function rejectedSentence(provider: CliProvider): string {
  const { rejected, signInCommand } = CLI_TEXT[provider];

  return filled(rejected, { command: signInCommand });
}

export function signedOutSentence(provider: CliProvider): string {
  const { before, command, after } = signedOutParts(provider);

  return `${before}${command}${after}`;
}

const CODEX_UNAVAILABLE = {
  "binary-missing": AI_TEXT.codexMissing,
  "home-refused": AI_TEXT.codexHomeRefused,
  "catalog-refused": AI_TEXT.codexCatalogRefused,
} as const;

export function unavailableSentence(entry: Readonly<CliUnavailable>): string {
  switch (entry.provider) {
    case "claude-code":
      return AI_TEXT.claudeCodeMissing;
    case "codex":
      return CODEX_UNAVAILABLE[entry.reason];
    default:
      return entry satisfies never;
  }
}
