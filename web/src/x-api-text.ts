import { MICROS_PER_USD, X_API_POST_MICROS } from "../../src/core/contract/x-api-contract.ts";
import type {
  XCheckFailure,
  XApiVerifyRefusal,
  XApiSettingsView,
} from "../../src/core/contract/x-api-contract.ts";
import type { XStoppedReadNote } from "../../src/core/contract/x-read-note.ts";
import { filled } from "./filled.ts";

export const X_API_TEXT = {
  paidLabel: "X API (paid)",
  autoBot: "Auto uses the Grok Bot because it’s ready.",
  autoApi:
    "Auto will read pasted X links through the paid X API because only its token is ready. Each item costs at most {item} per UTC day.",
  autoNone: "Auto keeps X links as link-only items because no reader is ready.",
  spend: "Paid X API limits: {item} per item and {day} per UTC day ({spent} counted today).",
  apiOnly:
    "Only the paid X API reads X links. If it can’t be used, the link stays link-only and the other readers are never tried.",
  tokenLabel: "Bearer token",
  tokenNoSealingKey: "Tokens need a secret key on this instance",
  tokenNone: "No token saved",
  tokenSaved: "Token saved",
  tokenUnreadable: "Saved token can’t be read",
  missingSecret:
    "This instance has no secret key to encrypt saved tokens, so a Bearer token can’t be saved.",
  saveToken: "Save token",
  removeToken: "Remove token",
  verifyToken: "Verify token",
  saveLimits: "Save limits",
  checkLimit: "Daily check limit (USD)",
  checkError:
    "Enter a daily check limit from {checkMin} to 100 USD. Use a period or comma, with up to 6 decimal places.",
  checkSpend:
    "Daily check limit: {check} per UTC day ({spent} counted today). Combined with the reading limit, this instance can spend at most {total} on X per UTC day.",
  checkHelp:
    "Once a UTC day, the daily check removes posts X deleted, protected, suspended or deactivated, and leaves them as link-only items. It also rereads edited posts. It reserves {batchPrice} per stored post up front, then counts what X bills. After an interrupted run, the count for that UTC day can differ from X’s bill. It takes at least half an hour and uses X’s state from when it starts, so a post deleted up to an hour earlier may wait until the next day. Check now asks X about the stored posts and removes the X content of items whose posts X no longer shows. A later scheduled run continues an unfinished check in the same library. After a restore replaces the library, the daily check starts again within the same limit. Check now skips edits and costs {price} per post X still shows. Both share the daily check limit, apart from the reading limit.",
  checkNow: "Check now",
  checkingNow: "Checking…",
  checkNeed:
    "Stored posts: {posts}; the daily check reserves {batchNeed}, and Check now costs at most {need}.",
  dailyLabel: "Daily check",
  stateNever: "Not run yet",
  stateRunning: "Waiting for X to finish.",
  stateProgress: "Checked {looked} of {ids} so far.",
  stateDone: "Finished {when}: {ids} checked, {removed} removed, {refreshed} refreshed.",
  stateFailed: "Stopped {when}. {reason}",
  partOld:
    "X didn’t finish one batch in time, so the daily check runs in two parts. This run checks posts older than a year.",
  partRecent:
    "X didn’t finish one batch in time, so the daily check runs in two parts. This run checks posts newer than a year.",
  retryHourly: "The daily check tries again within the hour.",
  checkRestoring:
    "Check now couldn’t start during a restore. Try again after the restore finishes, or cancel it under Backup in Settings.",
  checkReplaced:
    "A restore replaced the library, so this check stopped. Press Check now to check the restored posts.",
  nowRunning: "Check now is already running.",
  checkNoToken: "Check now needs a saved Bearer token that Threadsift can read.",
  itemLimit: "Per-item limit (USD)",
  dayLimit: "UTC day limit (USD)",
  verifyCost:
    "Verify token reads the credit balance and counts at most {cost} against the UTC day limit.",
  verified: "The saved Bearer token works. Your paid X API credit balance is {balance}.",
  failed: "Couldn’t complete the action. Try again.",
  noVerify: "Verify token needs a saved Bearer token that Threadsift can read.",
  dayFull: "Verify token can’t run because today’s UTC day limit has less than {cost} left.",
  readsWait:
    "Today’s remaining limit is below the per-item limit. Paid X API reads that need more wait until the next UTC day.",
  limitsHelp:
    "Enter amounts in USD: 0.10 to 10 per item, 0.30 to 100 per UTC day (at least the item limit), and {checkMin} to 100 for the daily check. Use a period or comma, with up to 6 decimal places.",
  itemError:
    "Enter an item limit from 0.10 to 10 USD. Use a period or comma, with up to 6 decimal places.",
  dayError:
    "Enter a UTC day limit from 0.30 to 100 USD that is at least the item limit. Use a period or comma, with up to 6 decimal places.",
  limitsChanged:
    "Couldn’t save the limits because they changed after this form opened. The form now shows the current values. Check them and save again.",
  saveUnconfirmed:
    "Couldn’t confirm whether the token was saved. Check the saved token state before trying again.",
  savingToken: "Saving token…",
  removingToken: "Removing token…",
  verifyingToken: "Verifying token…",
  savingLimits: "Saving limits…",
  savedToken: "Token saved",
  removedToken: "Token removed",
  savedLimits: "Limits saved",
  savedReader: "Reader saved",
  invalidToken: "Enter a Bearer token with no spaces, line breaks or control characters.",
} as const;

export const X_API_NOTICES = {
  "api-not-set-up":
    "Couldn’t read this X post because no paid X API token is saved, and other readers weren’t tried. Open X posts in Settings to save a token or choose another reader.",
  "api-key-unopened":
    "Couldn’t read this X post because the saved paid X API token can’t be opened, and other readers weren’t tried. Open X posts in Settings to replace it or choose another reader.",
  "api-key-rejected":
    "Couldn’t read this X post because the paid X API rejected the saved token. Replace it under X posts in Settings.",
  "api-not-enrolled":
    "Couldn’t read this X post because the X developer app isn’t enrolled in the pay-per-use package. Enroll it on X, then try again.",
  "api-ip-blocked":
    "Couldn’t read this X post because this instance’s IP address isn’t on your X allowlist. Add it on X, then try again.",
  "api-out-of-credits":
    "Couldn’t read this X post because your X account is out of credits or hit its spending limit. Add credits or raise the limit on X, then try again.",
  "api-refused":
    "Couldn’t read this X post because the paid X API refused the request. Check your X developer account or try again later.",
  "api-unreachable": "Couldn’t reach the paid X API to read this X post. Try again later.",
  "api-answer-unreadable":
    "Couldn’t read this X post because the paid X API returned an unreadable response. Try again later.",
  "api-replies-over-limit":
    "The X post was saved. The paid X API limit left no room to read all replies or quoted posts. The day limit resets at 00:00 UTC. If the item limit was reached, raise it under X posts in Settings.",
  "api-replies-rate-limited":
    "The X post was saved. X limited requests before all replies or quoted posts could be read.",
  "api-replies-out-of-credits":
    "The X post was saved. Your X account ran out of credits or hit its spending limit before all replies or quoted posts could be read. Add credits or raise the limit on X.",
  "api-replies-refused":
    "The X post was saved. The paid X API refused a request before all replies or quoted posts could be read. Check the saved token under X posts in Settings and your X developer account.",
  "api-replies-unanswered":
    "The X post was saved. The paid X API gave no readable answer before all replies or quoted posts could be read.",
} as const;

export const X_API_KEPT_NOTICES = {
  "api-replies-over-limit":
    "The paid X API limit left no room to read this X post again, so Threadsift kept the earlier copy. The day limit resets at 00:00 UTC. If the item limit was reached, raise it under X posts in Settings.",
  "api-replies-rate-limited":
    "X limited requests while this X post was read again, so Threadsift kept the earlier copy.",
  "api-replies-out-of-credits":
    "Your X account ran out of credits or hit its spending limit while this X post was read again, so Threadsift kept the earlier copy. Add credits or raise the limit on X.",
  "api-replies-refused":
    "The paid X API refused a request while this X post was read again, so Threadsift kept the earlier copy. Check the saved token under X posts in Settings and your X developer account.",
  "api-replies-unanswered":
    "The paid X API gave no readable answer while this X post was read again, so Threadsift kept the earlier copy.",
} as const satisfies Readonly<Record<XStoppedReadNote, string>>;

export const USD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 6,
});

export const xAmount = (micros: number) => USD.format(micros / MICROS_PER_USD);

export function spendText(spend: Readonly<XApiSettingsView>) {
  return filled(X_API_TEXT.spend, {
    item: xAmount(spend.itemLimitMicros),
    day: xAmount(spend.dayLimitMicros),
    spent: xAmount(spend.today.micros),
  });
}

export const VERIFY_REFUSALS = {
  "secret-missing":
    "Threadsift can’t open the saved token. Check this instance’s secret key, then save the token again.",
  "not-configured": "Save a Bearer token first.",
  "api-key-rejected": "X rejected the saved token. Replace it and save again.",
  "api-not-enrolled":
    "X says your developer app isn’t enrolled. Check its access in X’s developer console.",
  "api-ip-blocked":
    "X blocked this instance’s IP address. Check the allowed addresses in X’s developer console.",
  "api-out-of-credits":
    "X reports no credit left on your developer account. Check the balance in X’s developer console.",
  "api-rate-limited": "X is limiting requests. Try Verify token again later.",
  "api-refused":
    "X refused the balance request. Check your developer app’s access in X’s developer console.",
  "api-unreachable": "Couldn’t reach X. Check the connection and try again.",
  "api-answer-refused":
    "Threadsift couldn’t read X’s balance response. Try Verify token again later.",
  "day-limit":
    "Today’s UTC spend limit has no room left for Verify token. Raise the limit or try again on another UTC day.",
} as const satisfies Readonly<Record<XApiVerifyRefusal, string>>;

export const CHECK_REASONS = {
  "over-limit":
    "The daily check limit has no room left. Raise it or wait for the next UTC day. Check now continues after the last post it checked.",
  "timed-out": "X didn’t finish the daily check in time.",
  "job-failed": "X ended the check without a result.",
  "job-conflict":
    "X reported a check already running, but Threadsift couldn’t find one of its own.",
  "upload-refused": "X refused the list of post ids.",
  "upload-expired": "Sending the list of post ids to X timed out.",
  "download-expired": "Fetching X’s result timed out, so the result was lost.",
  "download-failed": "Threadsift couldn’t fetch X’s result after several tries.",
  "result-unreadable": "X’s result had unreadable lines, so nothing changed.",
  "api-rate-limited": "X is limiting requests.",
  "api-answer-refused": "Threadsift couldn’t read X’s answer.",
  "secret-missing": VERIFY_REFUSALS["secret-missing"],
  "not-configured": VERIFY_REFUSALS["not-configured"],
  "api-key-rejected": VERIFY_REFUSALS["api-key-rejected"],
  "api-not-enrolled": VERIFY_REFUSALS["api-not-enrolled"],
  "api-ip-blocked": VERIFY_REFUSALS["api-ip-blocked"],
  "api-out-of-credits": VERIFY_REFUSALS["api-out-of-credits"],
  "api-refused": "X refused a request. Check your developer app’s access in X’s developer console.",
  "api-unreachable": VERIFY_REFUSALS["api-unreachable"],
} as const satisfies Readonly<Record<XCheckFailure, string>>;

export const CHECK_MIN = xAmount(X_API_POST_MICROS);

export function checkSpendText(spend: Readonly<XApiSettingsView>) {
  return filled(X_API_TEXT.checkSpend, {
    check: xAmount(spend.checkLimitMicros),
    spent: xAmount(spend.check.spentTodayMicros),
    total: xAmount(spend.dayLimitMicros + spend.checkLimitMicros),
  });
}
