import type { XReadNote } from "../../src/core/contract/x-read-note.ts";
import type {
  XBotState,
  XCliBar,
  XReaderChoice,
} from "../../src/core/contract/x-settings-contract.ts";
import { X_API_NOTICES, X_API_TEXT } from "./x-api-text.ts";

export const X_TEXT = {
  sectionTitle: "X posts",
  intro:
    "The chosen reader fetches each pasted link to an X post. The item it makes shows the post and its replies like a Reddit thread. Links to X profiles and other X pages are saved as link-only items.",
  readerLabel: "Read X links with",
  botLabel: "Grok Bot",
  cliLabel: "grok CLI",
  versionLabel: "Version",
  failed: "Couldn’t save the setting. Try again.",
  noteSignedOut:
    "Run this command to sign in so the grok CLI can read X links. Replace <container> with your container’s name first.",
  noteNotProven:
    "Threadsift doesn’t use this grok CLI to read X posts. It has local tools Threadsift doesn’t allow, or it wrote or read a file during the check. Replace the grok CLI to run the check again, or restart the instance. In the command, replace <container> with your container’s name:",
  refusedLabel: "Skipped version",
  noteUnknown: "Couldn’t read the grok CLI’s sign-in state. Reload the page to check again.",
  noteNotInstalled:
    "To read X links with the grok CLI, install it, restart the instance, then sign in. Replace <container> with your container’s name in each command:",
  noteSearch:
    "The grok CLI can also read public web pages through xAI’s search. Sign in with a Grok account used only for this instance.",
  loadFailed: "Couldn’t load these settings. Reload the page.",
  installCommand:
    "podman exec -it -e HOME=/data/grok -e GROK_BIN_DIR=/data/grok/bin <container> bash -c 'curl -fsSL https://x.ai/cli/install.sh | bash'",
  restartCommand: "podman restart <container>",
  signInCommand: "podman exec -it -e HOME=/data/grok <container> grok login --device-auth",
} as const;

export const READER_LABELS = {
  auto: "Auto",
  "grok-bot": "Grok Bot",
  "grok-cli": "grok CLI",
  "x-api": X_API_TEXT.paidLabel,
} as const satisfies Readonly<Record<XReaderChoice, string>>;

export const READER_HELP = {
  "grok-bot": "Only Grok Bot reads X links. If it’s unavailable, an X item stays link-only.",
  "grok-cli":
    "Only the grok CLI reads X links. If it can’t be used, the link stays link-only and the Grok Bot is never tried.",
} as const satisfies Readonly<Record<Exclude<XReaderChoice, "auto" | "x-api">, string>>;

export const BOT_STATES = {
  ready: "ready",
  "not-configured": "not set up",
  "secret-missing": "key can’t be read",
  refused: "address not allowed",
} as const satisfies Readonly<Record<XBotState, string>>;

export const X_STATES = {
  "signed-in": "signed in",
  "signed-out": "signed out",
  "not-proven": "not supported",
  unknown: "sign-in state unknown",
  "not-installed": "not installed",
} as const;

export const REFUSED_REASONS = {
  "extra-tools":
    "It has local tools Threadsift doesn’t allow, so the version in use stays. Threadsift tries again when a newer version comes out.",
  "probe-acted":
    "It wrote or read a file during the check, so the version in use stays. Threadsift tries again when a newer version comes out.",
} as const satisfies Readonly<Record<XCliBar, string>>;

export const X_COPY_RESULT = {
  link: "Only the link was saved.",
  kept: "The earlier copy is still available.",
} as const;

export type XNoticeKey = XReadNote | "x-unreadable" | "x-kept";

export const X_NOTICES: Readonly<Record<XNoticeKey, string>> = {
  "bot-not-set-up":
    "Couldn’t read this X post because no Grok Bot is set up. The grok CLI wasn’t tried. Set up the bot in Settings, Grok Bot, or change the reader in Settings, X posts, then paste the link again.",
  "bot-key-unopened":
    "Couldn’t read this X post because the Grok Bot’s saved key can’t be opened. The grok CLI wasn’t tried. Save the address again with a new key in Settings, Grok Bot, or change the reader in Settings, X posts, then paste the link again.",
  "bot-address-refused":
    "Couldn’t read this X post because the Grok Bot’s saved address isn’t a public https address. The grok CLI wasn’t tried. Change the address in Settings, Grok Bot, or change the reader in Settings, X posts, then paste the link again.",
  "bot-timed-out": "The Grok Bot timed out while reading this X post.",
  "bot-failed":
    "Couldn’t read this X post through the Grok Bot. Check Settings, Grok Bot and run Test, then paste the link again.",
  "bot-unavailable": "The Grok Bot said it can’t read this X post.",
  "cli-not-installed":
    "Couldn’t read this X post because the grok CLI isn’t installed on this instance. Check Settings, X posts for how to install it, then paste the link again.",
  "cli-signed-out":
    "Couldn’t read this X post because the grok CLI is signed out. Check Settings, X posts, then paste the link again.",
  "cli-not-proven":
    "Couldn’t read this X post. The grok CLI has local tools Threadsift doesn’t allow, or it read or wrote a file during the check. Check Settings, X posts, then paste the link again.",
  "cli-unconfirmed":
    "Couldn’t read this X post. Threadsift couldn’t confirm which local tools the grok CLI had, or that the same program file was checked and run. Paste the link again.",
  "cli-usage-limit":
    "Couldn’t read this X post because the grok CLI reached its usage limit. Paste the link again later.",
  "cli-unreachable":
    "The grok CLI couldn’t reach xAI’s service to read this X post. Paste the link again later.",
  "cli-failed":
    "Couldn’t read this X post because the grok CLI didn’t give a usable answer. Paste the link again.",
  ...X_API_NOTICES,
  "x-unconfirmed":
    "Threadsift couldn’t check this post on X, or the fetched post didn’t match what X shows.",
  "x-answer-refused":
    "Couldn’t read this X post. The grok CLI gave the wrong post, or a thread that failed Threadsift’s checks.",
  "x-fewer-replies":
    "Reading this X post again found fewer replies, so Threadsift kept the saved copy.",
  "x-post-absent": "X doesn’t show this post. It may have been deleted or may not exist.",
  "x-unreadable": "This post couldn’t be read.",
  "x-kept": "This post couldn’t be read, so the saved copy was kept.",
};
