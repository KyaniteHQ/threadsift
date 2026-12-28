import { groupedNumber } from "../../../src/core/contract/format.ts";
import { REDDIT_SESSION_MAX } from "../../../src/core/contract/reddit-account-contract.ts";
import type {
  RedditAccountView,
  RedditVerifyResult,
} from "../../../src/core/contract/reddit-account-contract.ts";
import { MULTIPLE_REDDIT_SESSIONS } from "../../../src/core/contract/reddit-relay-contract.ts";
import type { RedditConnectState } from "../../../src/core/contract/reddit-relay-contract.ts";
import { REQUEST_DEADLINE_MS } from "../../../src/core/contract/request-waits.ts";
import { SECOND_MS } from "../../../src/core/contract/time-units.ts";
import { unusedAccountText } from "../base/reddit-unused-text.ts";
import { AI_TEXT } from "./ai-text.ts";

export const REDDIT_ACCOUNT_GUIDE_URL =
  "https://github.com/KyaniteHQ/threadsift/blob/main/docs/guides/reddit-account.md";

export const REDDIT_ACCOUNT_TEXT = {
  help: "Connect a Reddit account so Threadsift can read Reddit links added without the extension. Use a separate account, because Reddit’s User Agreement forbids scraping without written consent and the requests use that account’s session.",
  guideLink: "How to find the session cookie",
  fieldLabel: "Session cookie",
  fieldHelp:
    "Paste the value of the reddit_session cookie, with or without the reddit_session= prefix. Threadsift stores it encrypted on this instance, sends it only to reddit.com and never shows it again.",
  stateUnreadable:
    "This instance can’t open the saved session. Its secret key may have changed, or the stored session is damaged. Connect again.",
  connect: "Connect",
  connecting: "Connecting…",
  verify: "Verify",
  verifying: "Verifying…",
  disconnect: "Disconnect",
  disconnecting: "Disconnecting…",
  connected: "Reddit account connected",
  disconnected: "Reddit account disconnected",
  removeNothing: "No Reddit account is connected.",
  valueNeeded: "Enter a session cookie.",
  invalidValue: `Enter 1 to ${groupedNumber(REDDIT_SESSION_MAX)} characters: letters, digits and . _ ~ + / = % - only. Leave out spaces, semicolons and line breaks.`,
  resultOk: "Reddit accepted the session.",
  resultLoggedOut:
    "Reddit says the session is signed out. Connect again with a new session cookie.",
  resultBlocked:
    "Reddit refused the request. That doesn’t mean the session stopped working. Try again later.",
  resultLimited: "Reddit is limiting requests. Try again in a few minutes.",
  resultUnreachable: "Reddit didn’t answer. Try again.",
  resultTimeout: `Reddit didn’t answer within ${String(REQUEST_DEADLINE_MS / SECOND_MS)} seconds. Try again.`,
  resultNotConfigured: "Connect a Reddit account first.",
  connectExtension: "Connect with the extension",
  connectingExtension: "Connecting with the extension…",
  reconnectExtension: "Reconnect with the extension",
  reconnectingExtension: "Reconnecting with the extension…",
  extensionMissing:
    "The extension didn’t answer; it may not be installed or turned on. Press Connect Reddit in Threadsift extension settings, or paste the cookie into Session cookie.",
  extensionNoAccess:
    "The extension is missing a browser permission, so nothing was sent. In Threadsift extension settings, press Connect Reddit to allow access to cookies and reddit.com, or Save settings to allow access to the Threadsift address.",
  extensionSignedOut: "This browser isn’t signed in to Reddit. Sign in and try again.",
  extensionScopeRefused:
    "The extension’s agent token needs the Read and Reddit scopes. Create one with Read, Add and Reddit under Agent tokens, then enter it in Threadsift extension settings.",
  extensionTokenRefused:
    "The extension’s agent token isn’t valid or was revoked. Check or replace it in Threadsift extension settings.",
  extensionUnreachable:
    "The extension couldn’t reach this instance. Check the Threadsift address in Threadsift extension settings.",
  extensionFailed: "Couldn’t connect with the extension. Try again.",
  extensionUnconfirmed:
    "Couldn’t confirm whether the extension connected the Reddit account. Reload the page to check, or try again.",
  loadFailed: "Couldn’t load the Reddit account settings. Reload the page.",
  connectFailed:
    "Couldn’t confirm whether the Reddit account was connected. Reload the page to check, or try again.",
  verifyFailed: "Couldn’t verify the saved session. Try again.",
  disconnectFailed:
    "Couldn’t confirm whether the Reddit account was disconnected. Reload the page to check, or try again.",
} as const;

export const RESULT_TEXT = {
  ok: REDDIT_ACCOUNT_TEXT.resultOk,
  "logged-out": REDDIT_ACCOUNT_TEXT.resultLoggedOut,
  blocked: REDDIT_ACCOUNT_TEXT.resultBlocked,
  limited: REDDIT_ACCOUNT_TEXT.resultLimited,
  unreachable: REDDIT_ACCOUNT_TEXT.resultUnreachable,
  timeout: REDDIT_ACCOUNT_TEXT.resultTimeout,
  "not-configured": REDDIT_ACCOUNT_TEXT.resultNotConfigured,
  "secret-missing": AI_TEXT["secret-missing"],
  unreadable: REDDIT_ACCOUNT_TEXT.stateUnreadable,
} as const satisfies Record<RedditVerifyResult, string>;

const RELAY_TEXT = {
  connected: REDDIT_ACCOUNT_TEXT.connected,
  unavailable: REDDIT_ACCOUNT_TEXT.extensionFailed,
  none: REDDIT_ACCOUNT_TEXT.extensionFailed,
  expired: REDDIT_ACCOUNT_TEXT.extensionFailed,
  unreadable: REDDIT_ACCOUNT_TEXT.extensionFailed,
  "no-sealing-key": AI_TEXT["secret-missing"],
  "no-access": REDDIT_ACCOUNT_TEXT.extensionNoAccess,
  "signed-out": REDDIT_ACCOUNT_TEXT.extensionSignedOut,
  "multiple-sessions": MULTIPLE_REDDIT_SESSIONS,
  "scope-refused": REDDIT_ACCOUNT_TEXT.extensionScopeRefused,
  "token-refused": REDDIT_ACCOUNT_TEXT.extensionTokenRefused,
  unreachable: REDDIT_ACCOUNT_TEXT.extensionUnreachable,
  failed: REDDIT_ACCOUNT_TEXT.extensionFailed,
  "access-kept": REDDIT_ACCOUNT_TEXT.extensionFailed,
} as const satisfies Record<RedditConnectState, string>;

export function relayText(state: RedditConnectState): string {
  return RELAY_TEXT[state];
}

export function accountProblem(view: Readonly<RedditAccountView>): string | null {
  switch (view.state) {
    case "connected":
    case "none":
      return null;
    case "no-sealing-key":
      return AI_TEXT["secret-missing"];
    case "unreadable":
      return REDDIT_ACCOUNT_TEXT.stateUnreadable;
    case "expired":
      return unusedAccountText(view.state, view.readPath);
    default:
      return view satisfies never;
  }
}
