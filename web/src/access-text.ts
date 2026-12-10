import { RESET_CODE_MIN, SETUP_CODE_MIN } from "../../src/core/contract/setup-code.ts";

export const SETUP = {
  codeTitle: "Step 1 of 3: enter the setup code",
  codeWhereContainer:
    'In a container, find it in the SETUP_CODE variable or the "Setup code:" log line.',
  codeWhereWorker: "On Cloudflare, find it in the Worker’s SETUP_CODE secret.",
  codeLabel: "Setup code",
  create: "Create owner key",
  creating: "Creating…",
  codeWrong: "That setup code is wrong.",
  missingTitle: "No setup code set",
  missingHelp: "Run this command to add the Worker secret, then reload this page.",
  missingCommand: "wrangler secret put SETUP_CODE",
  shortTitle: "Setup code is too short",
  shortHelp: `The setup code must be at least ${SETUP_CODE_MIN} characters. Set a longer one, then reload this page.`,
  keyTitle: "Step 2 of 3: save your owner key",
  continue: "Continue",
  startTitle: "Step 3 of 3: choose how to start",
  startEmpty: "Start with an empty library",
  startRestore: "Restore from an export",
  startRestoreHelp:
    "Opens Backup in Settings to choose an export zip. Restore works only on an empty library.",
  failed: "Couldn’t create your owner key. Try again.",
} as const;

export const LOGIN = {
  heading: "Sign in",
  signIn: "Sign in",
  signingIn: "Signing in…",
  wrong: "That owner key is wrong.",
  changed: "The owner key changed. Sign in with the new key.",
  needsKey: "This Instance needs an owner key. Set OWNER_RESET_CODE to get one.",
  failed: "Couldn’t sign in. Try again.",
  lost: "Reset owner key",
  signOutAllExpired:
    "This browser’s session had already ended, so other browsers may still be signed in. Sign in and press Sign out of every browser again.",
} as const;

export const OWNER_KEY = {
  title: "Owner key",
  note: "Changing your owner key signs out other browsers. Agent tokens keep working.",
  show: "Show owner key",
  current: "Current owner key",
  change: "Change owner key",
  changing: "Changing…",
  changed: "New owner key",
  currentWrong: "That owner key is wrong.",
  failed: "Couldn’t create a new owner key. Try again.",
  resetAfterSignOut: "Sign out to open the reset page.",
  save: "Save this key to sign in again. It’s shown only once.",
  activate: "Activate key",
  activating: "Activating…",
  activationFailed: "Couldn’t confirm activation. Try again.",
  activationChanged: "This key can’t be activated. Reload the page to start again.",
  copyFailed: "The browser blocked copying. Copy the selected key from the field.",
} as const;

export const RESET = {
  heading: "Reset owner key",
  intro:
    "Set a one-time code in this Instance’s configuration, then enter it to get a new owner key.",
  container: `For a container, set OWNER_RESET_CODE to a code of at least ${RESET_CODE_MIN} characters, then restart the container.`,
  worker: `On Cloudflare, run this command and enter a code of at least ${RESET_CODE_MIN} characters.`,
  generate: "Run this command to generate a random code.",
  remove: "After the reset, remove OWNER_RESET_CODE from this Instance’s configuration.",
  workerCommand: "wrangler secret put OWNER_RESET_CODE",
  generateCommand: "openssl rand -base64 24",
  codeLabel: "Reset code",
  button: "Reset owner key",
  resetRevoke: "Also revoke every agent token",
  resetting: "Resetting…",
  back: "Back to sign in",
  done: "Open library",
  codeWrong: "That reset code is wrong.",
  missing: "This Instance has no reset code. Set OWNER_RESET_CODE first.",
  short: `This Instance’s reset code is shorter than ${RESET_CODE_MIN} characters. Set a longer one.`,
  used: "That reset code was already used. Set a new one in this Instance’s configuration.",
  failed: "Couldn’t confirm the reset. If the code was used, set a new one and try again.",
} as const;

export const SETTINGS = {
  title: "Settings",
  instanceSettings: "Instance settings",
  tokensTitle: "Agent tokens",
  tokensIntro:
    "Create a separate token for each program, such as the browser extension, Grok Bot or an MCP client. Tokens let programs use the library without your owner key, within the scopes you pick.",
  tokenName: "Token name",
  tokenNameRequired: "Enter a token name.",
  scopesLabel: "Scopes",
  scopeRead: "Read",
  scopeAdd: "Add",
  scopeDigest: "Digest",
  scopeDelete: "Delete",
  scopeReddit: "Reddit",
  scopeHintRead:
    "Searches and opens items, topic pages, the Index, the Log, the Proposals page, the Highlights page and stored images.",
  scopeHintAdd:
    "Saves one link or a batch of links. Reports the Threadsift bot’s version to this instance.",
  scopeHintDigest:
    "Queues a digest or topic page overview again. With Add, a token can also send its own digest with a link.",
  scopeHintDelete: "Removes an item.",
  scopeHintReddit:
    "Connects and disconnects your Reddit account for the browser extension. A token can never read the session back.",
  scopesRequired: "Select at least one scope.",
  scopesNone:
    "This token has no access because its scopes can’t be read. Revoke it and create a new one.",
  scopesMeta: "scopes: {scopes}",
  createToken: "Create token",
  creatingToken: "Creating…",
  tokenCreateFailed: "Couldn’t create the token. Try again.",
  tokensLoadFailed: "Couldn’t load agent tokens. Reload the page to try again.",
  revealTitleNamed: "New token: {name}",
  revealScopes: "This token has these scopes: {scopes}.",
  revealPaste: "This token won’t be shown again. Copy and paste it into the program’s settings.",
  tokenValue: "Token value",
  copy: "Copy",
  copied: "Copied",
  copyFailed: "The browser blocked copying. Copy the selected token from the field.",
  commandCopyFailed: "The browser blocked copying. Copy the selected command.",
  jumpLabel: "Jump to section",
  sectionsLabel: "Settings sections",
  done: "Close",
  created: "created {when}",
  lastUsed: "last used {when}",
  neverUsed: "never used",
  revoke: "Revoke",
  revokeAllFailed:
    "Couldn’t confirm whether all tokens were revoked. Try again or reload the page to check.",
  revokedAll: "All tokens revoked",
  revoking: "Revoking…",
  revokeManyAsk:
    "Revoke {count} tokens? Programs using them will lose access. This can’t be undone.",
  revokeOneAsk: "Revoke 1 token? Programs using it will lose access. This can’t be undone.",
  revokeAll: "Revoke all tokens",
  revokeNamed: "Revoke {name}",
  revokeEffect:
    "This deletes the token at once. Programs using it will lose access. This can’t be undone.",
  revokeAsk: "Revoke {name}?",
  revokeConfirm: "Revoke token",
  cancel: "Cancel",
  revokeFailed:
    "Couldn’t confirm whether {name} was revoked. Reload the page to check, or try again.",
  budgetLabel: "Daily budget",
  budgetHint:
    "New items per day, counted from 00:00 UTC. Links already in the library don’t count. Leave empty for no budget.",
  budgetInvalid: "Enter a whole number above 0, or leave the field empty.",
  budgetUsed: "Items added today (UTC): {added} of {limit}",
  budgetUsedUnlimited: "Items added today (UTC): {added}",
  budgetSpent: "This token has spent its daily budget. It can’t add new links until 00:00 UTC.",
  budgetChange: "Change budget",
  budgetChangeNamed: "Change budget for {name}",
  budgetSave: "Save budget",
  budgetSaveFailed:
    "Couldn’t confirm whether the new daily budget was saved. Reload the page to check, or try again.",
  signOut: "Sign out",
  signingOut: "Signing out…",
  signOutAsk: "Sign out of every browser, including this one? Agent tokens keep working.",
  signOutAll: "Sign out of every browser",
  signOutAllFailed:
    "Couldn’t confirm whether every browser was signed out. Reload the page to check this browser, or try again.",
  signOutFailed:
    "Couldn’t confirm whether you’re signed out. Reload the page to check, or try again.",
} as const;
