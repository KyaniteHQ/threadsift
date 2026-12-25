import type { CliUnavailable } from "../../../src/core/contract/ai-settings-contract.ts";
import {
  GROK_BOT_FIRST,
  GROK_BOT_IN_FLIGHT,
  VERIFY_WAIT_MS,
} from "../../../src/core/contract/grok-bot-contract.ts";
import { PROVIDERS } from "../../../src/core/contract/provider-families.ts";
import type { Provider, CliProvider } from "../../../src/core/contract/provider-families.ts";
import { SECOND_MS } from "../../../src/core/contract/time-units.ts";
import { filled } from "../base/filled.ts";
import { plural } from "../base/plural.ts";

export const AI_TEXT = {
  "key-needed":
    "An API key is needed on the first save or after changing Provider or Base URL. Enter a key and save again.",
  "provider-busy": "The provider is busy or failing. Press Verify again later.",

  publicUrlHelp:
    "Use a public HTTPS address. A private address, such as Ollama on your home network, works only in a container install.",
  saveDigests:
    "Also makes digests for older items that have text but no digest. Provider charges may apply.",
  fixedRedirect:
    "The provider answered with a redirect. Try again later or choose another provider.",
  redirected: "The Base URL redirected. Enter the final address instead.",
  help: "The saved provider makes a digest for each new item that has text. Verify makes a real digest from a short sample and adds no item.",
  provider: "Provider",
  compatible: "OpenAI-compatible URL",
  openrouter: "OpenRouter",
  anthropic: "Anthropic",
  openai: "OpenAI",
  xai: "xAI",
  workersAi: "Workers AI",
  claudeCode: "Claude Code in this container",
  codex: "Codex in this container",
  grokBot: "Grok Bot",
  grokBotFirst: GROK_BOT_FIRST,
  grokBotKeyUnreadable:
    "This instance can’t open the saved Grok Bot key. Save the address with a new key under Grok Bot in Settings first.",
  grokBotLink: "Grok Bot address and key",
  grokBotKey:
    "Grok Bot runs every AI task for the library. Threadsift uses the address and key saved under Grok Bot in Settings.",
  grokBotReplaces: "Saving Grok Bot removes the saved provider and any API key saved for it.",
  verifyingBot: "Waiting for Grok Bot…",
  botTimeout: `Grok Bot didn’t answer within ${String(VERIFY_WAIT_MS / SECOND_MS)} seconds. Check that its routine in Grok is on, then press Verify again.`,
  botWrongKey:
    "Grok Bot rejected the saved key or address. Check them with Test under Grok Bot in Settings, then press Verify again.",
  botUnreachable:
    "Couldn’t send the task to Grok Bot. It didn’t answer, returned an error or has no routine at that address. Press Test under Grok Bot in Settings, then press Verify again.",
  botRefused:
    "Threadsift rejected the saved Grok Bot address, so nothing was sent. Change it under Grok Bot in Settings to a public HTTPS address with no username, password, query or fragment.",
  workersAiHelp:
    "Workers AI runs on this instance’s Cloudflare account. It needs no URL or API key.",
  claudeCodeKeyNotNeeded:
    "No API key is needed. Claude Code uses its own sign-in in this container.",
  claudeCodeModelHelp: "If you choose only an effort, Claude Code picks the model.",
  recommendedModelHelp: "If you choose only an effort, Threadsift uses {model}.",
  claudeCodeSignedOut:
    "Claude Code isn’t signed in. Run {command} in this instance’s container, then reload this page.",
  claudeCodeSignInCommand: "claude auth login",
  claudeCodeRejected:
    "Claude Code rejected its sign-in. Run {command} in the container or replace the token in CLAUDE_CODE_OAUTH_TOKEN, then press Verify again.",
  claudeCodeCatalogHelp:
    "After a Claude Code update, a listed name can run a newer model. To stay on one version, choose Other… and enter its full name.",
  codexKeyNotNeeded: "No API key is needed. Codex uses its own sign-in in this container.",
  codexModelHelp:
    "If you choose only an effort, Threadsift uses the first visible model in Codex’s bundled catalog.",
  codexCatalogHelp: "Codex runs only models listed by codex debug models --bundled.",
  codexSignedOut:
    "Codex isn’t signed in. Run {command} in this instance’s container, then reload this page.",
  codexSignInCommand: "codex login --device-auth",
  claudeCodeNotStarted:
    "Couldn’t start Claude Code. Check that it’s installed in this instance’s container and can run, then press Verify again.",
  unavailableProviders: "Not available on this instance",
  claudeCodeMissing:
    "Claude Code isn’t available: the claude program isn’t on this instance’s PATH. Install it in the container, then restart the container.",
  codexMissing:
    "Codex isn’t available: the codex program isn’t on this instance’s PATH. Install it in the container, then restart the container.",
  codexHomeRefused:
    "Codex isn’t available: its home folder has content in AGENTS.md, AGENTS.override.md or skills. Remove it, then restart the container.",
  codexCatalogRefused:
    "Codex isn’t available: codex debug models --bundled returned no usable model catalog. Run it in the container to see why, then restart the container.",
  codexNotStarted:
    "Couldn’t start Codex. Check that it’s installed in this instance’s container and can run, then press Verify again.",
  codexRejected:
    "Codex rejected its sign-in. Run {command} in the container, then press Verify again.",
  baseUrl: "Base URL",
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
  model: "Model",
  effort: "Effort",
  effortHelp: "If you choose only a model, the CLI uses that model’s default effort.",
  effortHelpApi:
    "Levels come from the provider’s list for this model. Model default uses the provider’s own setting. Higher levels can cost more.",
  effortRefused:
    "The provider rejected this effort level. Re-enter the model name or choose another in Model to clear it, then save again.",
  connectEffortNote: "Connect doesn’t save Effort, so choose it again and save after connecting.",
  modelsLoading: "Loading models…",
  modelsKeyNeeded: "Enter an API key to show the model list, or enter a model name.",
  modelsWrongKey:
    "The provider rejected the API key. Check the key to load models, or enter a model name.",
  modelsUnreachable: "Couldn’t reach the provider to load models. You can enter a model name.",
  modelsNoList: "This provider doesn’t list models. Enter a model name.",
  modelsEmpty: "The provider’s model list is empty. Enter a model name.",
  modelsRefused:
    "Threadsift rejected this Base URL. Check the Base URL to load models, or enter a model name.",
  modelsFailed: "Couldn’t load the model list. You can enter a model name.",
  modelsFromDocs:
    "These names come from the provider’s documentation, not from the provider. Choose Other… to enter another name.",
  modelsCapped: "Showing {shown} of {count} models. Type to narrow the list.",
  modelsNoMatch: "No models match. Choose Other… to enter a name.",
  modelsTryAgain: "Try again",
  modelFilter: "Filter models",
  modelMatchOne: "{count} model",
  modelMatchMany: "{count} models",
  otherModel: "Other…",
  otherModelLabel: "Model name",
  defaultModel: "CLI default",
  unsetModel: "Default (uses {model})",
  defaultEffort: "Model default",
  invalidEffort:
    "This model rejected that effort level. Accepted levels: {levels}. Enter one or clear Effort, then save again.",
  noEfforts: "This model doesn’t accept effort levels. Clear Effort and save again.",
  key: "API key",
  keyChanged: "Enter an API key to save changes to Provider or Base URL.",
  keyDropped:
    "Threadsift cleared the key because Base URL changed. Enter it again for the new address.",
  keyUnreadable:
    "This instance can’t open the saved API key. Enter it again and save to replace it, or restore the original THREADSIFT_SECRET_KEY and reload this page.",
  optionalKeyHelp:
    "A key is optional. Leave empty to keep a saved key for the same Provider and Base URL. If either changes, the old key isn’t sent.",
  keyHelp:
    "Leave empty to keep the saved key while Provider stays the same. Enter a key if you change Provider.",
  connect: "Connect",
  connecting: "Connecting…",
  connectReady: "OpenRouter is ready. Press Connect again.",
  connectHelp:
    "Opens OpenRouter to create a key for this instance. Threadsift saves it like a key entered by hand.",
  connectUnavailable:
    "To connect with OpenRouter and create a key, set THREADSIFT_PUBLIC_ORIGIN to this instance’s public web address. You can still enter an API key by hand.",
  connectStale:
    "AI settings changed since the page loaded, so Connect didn’t start. Reload the page and press Connect again.",
  connectFailed: "Couldn’t start Connect. Try again.",
  connected: "OpenRouter key saved. Press Verify to check the model.",
  connectActivationPending:
    "The key is saved. OpenRouter hasn’t activated it yet, so digests for older items didn’t start. Wait about a minute, press Verify to check the key, then press Save to start those digests.",
  connectIncomplete:
    "Threadsift couldn’t confirm the OpenRouter connection. Choose OpenRouter as the Provider and press Connect again.",
  connectIncompleteSaved:
    "Threadsift couldn’t confirm the OpenRouter connection. Press Verify to check the saved key.",
  connectSettingsChanged:
    "AI settings changed while you were on OpenRouter, so nothing was saved. Choose OpenRouter as the Provider and press Connect again.",
  connectPossibleOrphan:
    "OpenRouter may have created a key that Threadsift didn’t save. You can delete unused keys in your OpenRouter account, then choose OpenRouter as the Provider and press Connect again.",
  connectModelNeeded: "Enter a model before pressing Connect.",
  save: "Save",
  saving: "Saving…",
  saved: "Settings saved",
  verify: "Verify",
  verifying: "Verifying…",
  verified: "Digest received",
  verifiedBy: "Digest received from {model}",
  loadFailed: "Couldn’t load the AI settings. Reload the page.",
  saveFailed: "Couldn’t save provider settings. Try again.",
  saveRestoring:
    "Couldn’t save provider settings during a restore. Press Save again after it finishes, or cancel it under Backup in Settings.",
  verifyFailed: "Couldn’t verify the provider. Try again.",
  verifyRestoring:
    "Couldn’t verify the provider during a restore. Press Verify again after it finishes, or cancel it under Backup in Settings.",
  "secret-missing":
    "THREADSIFT_SECRET_KEY is missing, invalid or changed on this instance. Set it in the container environment or as a Worker secret to 32 random bytes (64 hex characters). If keys were already saved with an earlier secret key, restore that key instead. Then reload the page.",
  "wrong-key": "The provider rejected the API key. Check the key and save again.",
  "model-not-found": "The provider doesn’t recognize this model. Check it and save again.",
  "no-json":
    "The provider didn’t return a valid digest. Choose a model that supports structured JSON output and save again.",
  declined:
    "The provider’s content filter blocked the digest. Choose another model or provider and save again.",
  "cut-off":
    "The provider cut off the digest at its output limit. Choose a model that answers briefly in JSON or has a larger output limit, then save again.",
  unreachable: "Couldn’t reach the provider. Check the Base URL and the network connection.",
  timeout: "The provider took too long to answer. Press Verify again.",
  refused: "Enter an HTTP or HTTPS address with no username, password, query or fragment.",
  refusedPublic: "Enter a public HTTPS address with no username, password, query or fragment.",
  "not-configured": "Save a provider first.",
  "bot-error":
    "Grok Bot took the task but reported an error. Check the bot in Grok, then press Verify again.",
  "bot-busy": `Grok Bot already has ${String(GROK_BOT_IN_FLIGHT)} tasks waiting, so Threadsift sent none. Press Verify again later.`,
  "provider-unavailable":
    "This provider isn’t available on this instance. Choose another provider.",
} as const;

export const CLI_TEXT = {
  "claude-code": {
    keyNotNeeded: AI_TEXT.claudeCodeKeyNotNeeded,
    modelHelp: AI_TEXT.claudeCodeModelHelp,
    catalogHelp: AI_TEXT.claudeCodeCatalogHelp,
    signedOut: AI_TEXT.claudeCodeSignedOut,
    signInCommand: AI_TEXT.claudeCodeSignInCommand,
    rejected: AI_TEXT.claudeCodeRejected,
    notStarted: AI_TEXT.claudeCodeNotStarted,
  },
  codex: {
    keyNotNeeded: AI_TEXT.codexKeyNotNeeded,
    modelHelp: AI_TEXT.codexModelHelp,
    catalogHelp: AI_TEXT.codexCatalogHelp,
    signedOut: AI_TEXT.codexSignedOut,
    signInCommand: AI_TEXT.codexSignInCommand,
    rejected: AI_TEXT.codexRejected,
    notStarted: AI_TEXT.codexNotStarted,
  },
} as const;

export function modelMatchCount(count: number): string {
  return plural(count, AI_TEXT.modelMatchOne, AI_TEXT.modelMatchMany);
}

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
    default: {
      const exhaustive: never = entry;

      return exhaustive;
    }
  }
}

export function redirectText(provider: Provider): string {
  return "baseUrl" in PROVIDERS[provider].fields ? AI_TEXT.redirected : AI_TEXT.fixedRedirect;
}
