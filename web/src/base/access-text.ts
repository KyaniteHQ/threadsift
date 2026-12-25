import { LOG_RESET_CODE_LIFETIME_MS } from "../../../src/core/contract/access-contract.ts";
import { RESET_CODE_MIN, SETUP_CODE_MIN } from "../../../src/core/contract/setup-code.ts";

export const SETUP = {
  codeTitle: "Step 1 of 3: enter the setup code",
  codeWhereContainer:
    "In a container, find it in the SETUP_CODE variable or the “Setup code:” log line.",
  codeWhereWorker: "On Cloudflare, find it in the Worker’s SETUP_CODE secret.",
  codeLabel: "Setup code",
  create: "Create owner key",
  creating: "Creating…",
  codeWrong: "That setup code is wrong.",
  missingTitle: "No setup code set",
  missingHelp: `In the Cloudflare dashboard, open Workers & Pages under Compute and select this Worker, then Settings. Under Runtime variables and secrets, choose Add variable. Enter SETUP_CODE as the Key, enter a code of at least ${String(SETUP_CODE_MIN)} characters as the Value, check Secret, and choose Add 1 variable and deploy. Then reload this page.`,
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
  needsKey: "This instance needs a new owner key before you sign in. Your library is unchanged.",
  failed: "Couldn’t sign in. Try again.",
  lost: "Reset owner key",
  signOutAllExpired:
    "This browser’s session had already ended, so other browsers may still be signed in. Sign in and press Sign out of every browser again.",
} as const;

export const OWNER_KEY = {
  title: "Owner key",
  note: "Changing your owner key signs out other browsers. Agent tokens keep working.",
  show: "Show owner key",
  hide: "Hide owner key",
  showWord: "Show",
  hideWord: "Hide",
  current: "Current owner key",
  change: "Change owner key",
  changing: "Changing…",
  changed: "New owner key",
  currentWrong: "That owner key is wrong.",
  failed: "Couldn’t create a new owner key. Try again.",
  needsReset: "This instance needs a new owner key.",
  resetAfterSignOut: "Sign out to open the reset page.",
  save: "Save this key in your password manager to sign in again. It’s shown only once.",
  keySaved: "This key is saved",
  activate: "Activate key",
  activating: "Activating…",
  activationFailed: "Couldn’t confirm activation. Try again.",
  activationChanged: "This key can’t be activated. Reload the page to start again.",
  activationUnconfirmed:
    "Couldn’t confirm activation, and the time ran out. Try again to check whether this key is active.",
  overTitle: "Key not activated",
  expired:
    "The time to activate this key ran out, so it won’t work. If you saved the key, delete it from your password manager.",
  refused:
    "This instance refused the key, so it won’t work. Another reset or a restart can cause this. If you saved the key, delete it from your password manager.",
  copyFailed: "The browser blocked copying. Copy the selected key from the field.",
} as const;

export const SIGN_OUT_LOSS = {
  one: "Signing out removes 1 unsaved note. This can’t be undone.",
  many: "Signing out removes {count} unsaved notes. This can’t be undone.",
  unknown: "Signing out removes unsaved notes. This can’t be undone.",
} as const;

export const RESET = {
  heading: "Reset owner key",
  introLog: `Threadsift writes a one-time reset code to this instance’s log. A reset code can start a reset for ${String(LOG_RESET_CODE_LIFETIME_MS / 60_000)} minutes.`,
  introEnvironment: "To confirm you run this instance, add a one-time code to its configuration.",
  introSecret: "To confirm you run this instance, save a one-time code as a secret in Cloudflare.",
  writeLog: "Write reset code to log",
  writingLog: "Writing…",
  writeFailed: "Couldn’t write a reset code. Try again.",
  logWritten: "Reset code written. Copy the code from the log line that ends “written {stamp}”.",
  logRecent:
    "A reset code is already in the log. Copy the code from the line that ends “written {stamp}”.",
  logSpent: "The last reset code was used. You can write a new one after {next}.",
  logHistory:
    "Copy the code from the log line that ends “written {stamp}”, unless you already used it.",
  codeExpired: "This reset code expired.",
  writeNew: "Write a new reset code",
  logWhere: "Open the container in your container tool and choose Logs, or run this in a terminal:",
  logCommand: "podman logs threadsift",
  environmentStep:
    "Copy this line, add it to the container’s environment, and recreate the container.",
  environmentRemove: "After the reset, remove that line and recreate the container.",
  secretCopy: "Copy this code.",
  secretOpen:
    "In the Cloudflare dashboard, open Workers & Pages under Compute and select this Worker, then Settings.",
  secretAdd:
    "Under Runtime variables and secrets, choose Add variable. Enter OWNER_RESET_CODE as the Key, paste the code as the Value, and check Secret.",
  secretDeploy: "Choose Add 1 variable and deploy.",
  secretRemove:
    "After the reset, delete OWNER_RESET_CODE in the same place: choose Delete next to it, then Delete & Deploy.",
  secretWaiting: "Waiting for Cloudflare to apply the secret…",
  enterOwn: "Use a code you already set",
  leaveOwn: "Use the code made for you",
  ownHelp: "Enter the reset code that this instance already has in OWNER_RESET_CODE.",
  effect: "Resetting signs out every other browser.",
  codeLabel: "Reset code",
  copyFailed: "The browser blocked copying. Copy the selected code from the field.",
  button: "Reset owner key",
  resetRevoke: "Also revoke every agent token",
  resetting: "Resetting…",
  back: "Back to sign in",
  done: "Activate key and open library",
  codeWrongLog: "That reset code is wrong or expired. Write a new one to the log.",
  usedLog: "That reset code was already used. Write a new one to the log.",
  notYetEnvironment:
    "This instance does not have that code. Check that the line is in the container’s environment and that the container was recreated.",
  notYetSecret:
    "This instance does not have that code yet. Check that the secret is saved and deployed, then try again.",
  notYetOwn: "This instance does not have that code. Check OWNER_RESET_CODE and try again.",
  usedAutomatic: "That reset code was already used. This page made a new one.",
  usedOwn: "That reset code was already used. Set a new one or use the code made for you.",
  short: `This instance’s reset code is shorter than ${String(RESET_CODE_MIN)} characters. Use a longer one.`,
  failed: "Couldn’t confirm the reset. Try again.",
} as const;

export const TIME_LEFT = {
  underMinute: "Less than a minute",
  oneMinute: "{count} minute",
  minutes: "{count} minutes",
} as const;

export const KEY_TIME = {
  running: "{left} left to activate this key.",
  warning: "{left} left. Activate the key before then, or it won’t work.",
  unknown: "The time left to activate this key isn’t known.",
} as const;

export const CODE_TIME = {
  running: "{left} left to use this code.",
  warning: "{left} left. Reset the owner key before then.",
  unknown: "The time left to use this code isn’t known.",
} as const;

export const SPENT_RESET_CODE = {
  secret:
    "OWNER_RESET_CODE still holds a reset code that was already used. In the Cloudflare dashboard, open the Worker’s Settings, find OWNER_RESET_CODE under Runtime variables and secrets, choose Delete, then choose Delete & Deploy.",
  environment:
    "OWNER_RESET_CODE still holds a reset code that was already used. Delete it from the container’s environment and recreate the container.",
} as const;

export const SETTINGS = {
  title: "Settings",
  tokensHelp:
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
  scopeHintAdd: "Saves one link or a batch of links.",
  scopeHintDigest:
    "Queues a digest or topic page overview again. With Add, a token can also send its own digest with a link.",
  scopeHintDelete: "Removes an item.",
  scopeHintReddit:
    "Connects and disconnects your Reddit account for the browser extension. A token can never read the session back.",
  scopesRequired: "Select at least one scope.",
  scopesNone:
    "This token has no access because its scopes can’t be read. Revoke it and create a new one.",
  createToken: "Create token",
  creatingToken: "Creating…",
  tokenCreateFailed: "Couldn’t create the token. Try again.",
  tokenUnconfirmed: "Creation wasn’t confirmed. Check the token list before you try again.",
  tokenFromFailedAttempt: "May be from the failed attempt",
  tokensLoadFailed: "Couldn’t load agent tokens. Reload the page to try again.",
  revealTitleNamed: "New token: {name}",
  revealScopes: "This token has these scopes: {scopes}.",
  revealPaste: "This token won’t be shown again. Copy and paste it into the program’s settings.",
  tokenValue: "Token value",
  copy: "Copy",
  copied: "Copied",
  copyFailed: "The browser blocked copying. Copy the selected token from the field.",
  commandCopyFailed: "The browser blocked copying. Copy the selected command.",
  done: "Close",
  lastUsed: "Last used {when}",
  neverUsed: "Never used",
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
