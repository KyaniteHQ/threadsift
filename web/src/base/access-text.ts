import { LOG_RESET_CODE_LIFETIME_MS } from "../../../src/core/contract/access-contract.ts";
import { PASSKEY_NAME_MAX } from "../../../src/core/contract/passkey-wire.ts";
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
  missingHelp: `In the Cloudflare dashboard, open Workers & Pages under Compute and select this Worker, then Settings. Under Runtime variables and secrets, press Add variable. Enter SETUP_CODE as the Key, enter a code of at least ${String(SETUP_CODE_MIN)} characters as the Value, check Secret, and press Add 1 variable and deploy. Then reload this page.`,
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
  failed: "Couldn’t sign in. Try again.",
  lost: "Reset owner key",
  lostOverHttp:
    "Threadsift accepted the sign-in, but this browser is signed out. Open Threadsift at an https address, then sign in.",
  lostOnLoopback:
    "Threadsift accepted the sign-in, but this browser is signed out. Sign in with another browser on this computer, or open Threadsift at an https address.",
  lostOverHttps:
    "Threadsift accepted the sign-in, but this browser is signed out. Allow cookies for this address, then sign in again.",
  signOutAllExpired:
    "This browser’s session had already ended, so other browsers may still be signed in. Sign in and press Sign out of every browser again.",
} as const;

export const PASSKEY = {
  title: "Passkeys",
  signIn: "Sign in with a passkey",
  signingIn: "Waiting for your passkey…",
  notConfirmed: "The passkey didn’t confirm it. Try again, or use your owner key.",
  unknown:
    "This instance doesn’t recognize that passkey. Choose another passkey, or sign in with your owner key.",
  stopped: "No passkey was used. Try again, or sign in with your owner key.",
  refused: "Couldn’t sign in with that passkey. Try again, or sign in with your owner key.",
  help: "A passkey signs you in with your fingerprint, face or device PIN, and lets you add or remove another. Your password manager can add one by itself when you sign in with the owner key. Keep that key: you need it when a passkey is lost.",
  added: "Added {when}",
  used: "last used {when}",
  synced: "Synced to your other devices.",
  oneDevice: "On one device only.",
  none: "No passkeys yet.",
  otherWay: "Use a passkey instead",
  asking: "Waiting for your passkey…",
  rename: "Rename",
  renameNamed: "Rename {name}",
  renameSave: "Save name",
  renameFailed: "Couldn’t save the name. Try again.",
  worksAt: "Works only at {host}.",
  name: "Passkey name",
  nameWrong: `Enter a name of 1 to ${PASSKEY_NAME_MAX} characters.`,
  add: "Add passkey",
  adding: "Adding…",
  cancelled: "No passkey was added. Try again.",
  already: "This passkey provider already has a passkey for this instance.",
  notAdded: "Couldn’t add a passkey. Try again.",
  addRefused:
    "Couldn’t add that passkey. If your password manager saved it, delete it there. Then try again.",
  addUnconfirmed:
    "Couldn’t confirm whether the passkey was added. If it isn’t in the list, delete it from your password manager or device before you try again.",
  remove: "Remove",
  removeNamed: "Remove {name}",
  removeAsk:
    "Remove {name}? It can’t sign in after that. Browsers that are signed in stay signed in until you press Sign out of every browser.",
  removeConfirm: "Remove passkey",
  removing: "Removing…",
  notRemoved: "Couldn’t remove the passkey. Try again.",
  removeUnconfirmed:
    "Couldn’t confirm whether the passkey was removed. Check the list before you try again.",
  listFailed: "Couldn’t load the passkeys. Reload the page.",
  nowhere:
    "Passkeys work only at an https address with a name, or at localhost. If this instance has a public address, open it there.",
  unsupported:
    "This browser doesn’t support passkeys. To add one, open this page in another browser.",
  noOwnStore:
    "This browser can’t save passkeys itself. Use a security key or a password manager’s extension.",
} as const;

export const OWNER_KEY = {
  title: "Owner key",
  note: "Changing your owner key signs out other browsers and removes every passkey. Agent tokens keep working.",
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
  save: "Save this key in your password manager. You need it to sign in, and it’s shown only once.",
  keySaved: "This key is saved",
  activate: "Activate key",
  activating: "Activating…",
  activationFailed: "Couldn’t confirm activation. Try again.",
  activationChanged: "This key can’t be activated. Reload the page to start again.",
  activationUnconfirmed:
    "Couldn’t confirm activation, and the time ran out. Try again to check whether this key is active.",
  overTitle: "Key not activated",
  expired:
    "This key wasn’t activated in time, so it won’t work. If you saved it, delete it from your password manager.",
  refused:
    "This instance refused the key, so it won’t work. Another reset or a restart can cause this. If you saved it, delete it from your password manager.",
  copyFailed: "The browser blocked copying. Copy the selected key from the field.",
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
    "Under Runtime variables and secrets, press Add variable. Enter OWNER_RESET_CODE as the Key, paste the code as the Value, and check Secret.",
  secretDeploy: "Press Add 1 variable and deploy.",
  secretRemove:
    "After the reset, delete OWNER_RESET_CODE in the same place: press Delete next to it, then Delete & Deploy.",
  secretWaiting: "Waiting for Cloudflare to apply the secret…",
  enterOwn: "Use a code you already set",
  leaveOwn: "Use the code made for you",
  ownHelp: "Enter the reset code that this instance already has in OWNER_RESET_CODE.",
  effect:
    "Resetting signs out every other browser and removes every passkey. If you also revoke the agent tokens, programs using them will lose access. This can’t be undone.",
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
    "This instance doesn’t have that code. Check that the line is in the container’s environment and that the container was recreated.",
  notYetSecret:
    "This instance doesn’t have that code yet. Check that the secret is saved and deployed, then try again.",
  notYetOwn: "This instance doesn’t have that code. Check OWNER_RESET_CODE and try again.",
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
  warning: "{left} left to activate this key. After that, it won’t work.",
  unknown: "The time left to activate this key isn’t known.",
} as const;

export const CODE_TIME = {
  running: "{left} left to use this code.",
  warning: "{left} left to use this code. After that, it won’t work.",
  unknown: "The time left to use this code isn’t known.",
} as const;

export const SPENT_RESET_CODE = {
  secret:
    "OWNER_RESET_CODE still holds a used reset code. In the Cloudflare dashboard, open the Worker’s Settings, find OWNER_RESET_CODE under Runtime variables and secrets, press Delete, then press Delete & Deploy.",
  environment:
    "OWNER_RESET_CODE still holds a used reset code. Delete it from the container’s environment and recreate the container.",
} as const;

export const SETTINGS = {
  tokensHelp:
    "Create a separate token for each program, such as the browser extension, Grok Bot or a script. Tokens let programs use the library without your owner key, within the scopes you choose.",
  tokenName: "Token name",
  tokenNameRequired: "Enter a token name.",
  scopesLabel: "Scopes",
  scopeRead: "Read",
  scopeAdd: "Add",
  scopeChange: "Change",
  scopeDelete: "Delete",
  scopeHintRead:
    "Searches and opens items, and reads the list of topics, the Highlights page and stored images.",
  scopeHintAdd: "Saves one link or a batch of links.",
  scopeHintChange:
    "Corrects titles, topics and tags. With Read, a token can also run a digest again. With Add, it can also send its own digest with a link.",
  scopeHintDelete: "Deletes an item or replaces its saved content.",
  scopesRequired: "Choose at least one scope.",
  scopesNone:
    "This token has no access because its scopes can’t be read. Revoke it and create a new one.",
  apiGuide: "API guide for agents and scripts",
  createToken: "Create token",
  creatingToken: "Creating…",
  tokenCreateFailed: "Couldn’t create the token. Try again.",
  tokenUnconfirmed:
    "Couldn’t confirm whether the token was created. Check the token list before you try again.",
  tokenFromFailedAttempt: "May be from the failed attempt",
  tokensLoadFailed: "Couldn’t load the agent tokens. Reload the page.",
  revealTitleNamed: "New token: {name}",
  revealScopes: "Scopes: {scopes}.",
  revealPaste: "Copy this token into the program’s settings now. It won’t be shown again.",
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
    "Couldn’t confirm whether all tokens were revoked. Reload the page to check, or try again.",
  revokedAll: "All tokens revoked",
  revoking: "Revoking…",
  revokeManyAsk:
    "Revoke {count} tokens? Programs using them will lose access. This can’t be undone.",
  revokeOneAsk: "Revoke 1 token? Programs using it will lose access. This can’t be undone.",
  revokeAll: "Revoke all tokens",
  revokeNamed: "Revoke {name}",
  revokeEffect: "Programs using this token will lose access. This can’t be undone.",
  revokeAsk: "Revoke {name}?",
  revokeConfirm: "Revoke token",
  cancel: "Cancel",
  revokeFailed:
    "Couldn’t confirm whether {name} was revoked. Reload the page to check, or try again.",
  budgetLabel: "Daily budget",
  budgetNote: "New items per day. Leave empty for no limit.",
  budgetHint: "Counted from 00:00 UTC. Links already in the library don’t count.",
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
