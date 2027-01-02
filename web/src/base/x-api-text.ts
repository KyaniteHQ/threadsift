import { groupedNumber } from "../../../src/core/contract/format.ts";
import { MINUTE_MS } from "../../../src/core/contract/time-units.ts";
import {
  MICROS_PER_USD,
  X_API_CHECK_LIMIT_MAX_MICROS,
  X_API_DAY_LIMIT_MAX_MICROS,
  X_API_DAY_LIMIT_MIN_MICROS,
  X_API_ITEM_LIMIT_MAX_MICROS,
  X_API_ITEM_LIMIT_MIN_MICROS,
  X_API_POST_MICROS,
  X_CHECK_RETRY_MS,
  batchNeedMicros,
  postsPaidBy,
} from "../../../src/core/contract/x-api-contract.ts";
import type {
  XCheckFailure,
  XApiVerifyRefusal,
  XApiSettingsView,
} from "../../../src/core/contract/x-api-contract.ts";
import type { XStoppedReadNote } from "../../../src/core/contract/x-read-note.ts";
import { filled } from "./filled.ts";
import { plural } from "./plural.ts";

const PLAIN_AMOUNT = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
  trailingZeroDisplay: "stripIfInteger",
});

const range = (minMicros: number, maxMicros: number) =>
  `${PLAIN_AMOUNT.format(minMicros / MICROS_PER_USD)} to ${PLAIN_AMOUNT.format(maxMicros / MICROS_PER_USD)} USD`;

const ITEM_RANGE = range(X_API_ITEM_LIMIT_MIN_MICROS, X_API_ITEM_LIMIT_MAX_MICROS);
const DAY_RANGE = range(X_API_DAY_LIMIT_MIN_MICROS, X_API_DAY_LIMIT_MAX_MICROS);
const CHECK_RANGE = range(X_API_POST_MICROS, X_API_CHECK_LIMIT_MAX_MICROS);

export const X_API_TEXT = {
  paidLabel: "X API (paid)",
  autoBot: "Auto uses Grok Bot because it’s ready.",
  autoApi:
    "Auto reads pasted X links through the paid X API because only its token is ready. Each item costs at most {item} per UTC day.",
  autoNone: "Auto keeps X links as link-only items because no reader is ready.",
  apiOnly: "Only the paid X API reads X links. If it’s unavailable, an X item stays link-only.",
  tokenLabel: "Bearer token",
  tokenNone: "No token saved",
  tokenUnreadable:
    "This instance can’t open the saved token. Save it again, or restore the original THREADSIFT_SECRET_KEY and reload this page.",
  missingSecret:
    "This instance has no secret key to encrypt saved tokens, so a Bearer token can’t be saved.",
  saveToken: "Save token",
  removeToken: "Remove token",
  verifyToken: "Verify token",
  saveLimits: "Save limits",
  checkLimit: "Daily check limit (USD)",
  checkError: `Enter a daily check limit from ${CHECK_RANGE}. Use a period or comma, with up to 6 decimal places.`,
  checkHelp:
    "The daily check runs once per UTC day. It removes the content of posts X no longer shows, which leaves link-only items, and rereads edited posts. It reserves {batchPrice} per stored post, then counts what X bills. After an interrupted run, that day’s count can differ from X’s bill. A post deleted up to an hour before its check may stay until its next check. Check now looks for the same posts but not for edits. It costs {price} per post X still shows. Both use the daily check limit, which is separate from the reading limit.",
  checkNow: "Check now",
  checkingNow: "Checking…",
  checkNeed:
    "Stored posts: {posts}. To check all of them, the daily check reserves {batchNeed}, and Check now costs at most {need}.",
  lastCheck: "Last check",
  stateWaiting: "The daily check is waiting for X to finish.",
  stateProgress: "Check now: {looked} of {ids} posts so far",
  stateDone: "{name}: {day}",
  stateDonePart: "{name}: {day}. {days}",
  stateFailed: "{name}: stopped {day}.",
  doneDetail: "{ids} checked, {removed} removed, {refreshed} refreshed. Finished {when}.",
  failedDetail: "Stopped {when}.",
  partOld:
    "X didn’t finish in time, so the daily check was split. This part checked only posts older than a year.",
  partRecent: "This check went on after the posts that an earlier one checked.",
  retryHourly: `The daily check tries again within ${String(X_CHECK_RETRY_MS / MINUTE_MS)} minutes.`,
  checkRestoring:
    "Check now couldn’t start during a restore. Try again after it finishes, or cancel it under Backup in Settings.",
  checkReplaced:
    "A restore replaced the library, so this check stopped. Press Check now to check the restored posts.",
  nowRunning: "Check now is already running.",
  checkNoToken: "Check now needs a saved Bearer token that Threadsift can read.",
  itemLimit: "Per-item limit (USD)",
  dayLimit: "UTC day limit (USD)",
  verifyCost:
    "Verify token reads the credit balance and counts at most {cost} against the UTC day limit.",
  verified: "The saved Bearer token works. Your paid X API credit balance is {balance}.",
  removeUnconfirmed:
    "Couldn’t confirm whether the token was removed. Check whether a token is saved before you try again.",
  verifyFailed: "Couldn’t verify the token. Try again.",
  limitsUnconfirmed: "Couldn’t confirm whether the limits were saved. Save them again.",
  checkUnconfirmed:
    "Couldn’t confirm whether the check started. If it did, its progress appears here. Starting it again can cost X credit twice.",
  noVerify: "Verify token needs a saved Bearer token that Threadsift can read.",
  dayFull: "Verify token can’t run because today’s UTC day limit has less than {cost} left.",
  readsWait:
    "Today’s remaining limit is below the per-item limit. Paid X API reads that need more than what’s left wait until the next UTC day or until you raise the limit.",
  itemHelp: `The most one item can cost per UTC day, from ${ITEM_RANGE}.`,
  dayHelp: `The most that reading X links can cost per UTC day, from ${DAY_RANGE} and at least the per-item limit. {spent} counted today.`,
  checkLimitHelp: `The most that the daily check and Check now can cost per UTC day, from ${CHECK_RANGE}. {spent} counted today. With the reading limit, this instance can spend at most {total} on X per UTC day.`,
  itemError: `Enter an item limit from ${ITEM_RANGE}. Use a period or comma, with up to 6 decimal places.`,
  dayError: `Enter a UTC day limit from ${DAY_RANGE} that is at least the item limit. Use a period or comma, with up to 6 decimal places.`,
  limitsChanged:
    "The limits changed in another tab or on another device. Check the values and save again.",
  saveUnconfirmed:
    "Couldn’t confirm whether the token was saved. Check whether a token is saved before you try again.",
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
  "api-key-unopened":
    "Threadsift can’t open your saved X API token. Save it again under X posts in Settings.",
  "api-key-rejected": "X rejected your saved X API token. Replace it under X posts in Settings.",
  "api-not-enrolled":
    "Your X developer app isn’t enrolled in the pay-per-use package. Enroll it on X.",
  "api-ip-blocked": "This instance’s IP address isn’t on your X allowlist. Add it on X.",
  "api-out-of-credits":
    "Your X API credit is used up or your spending limit on X is reached. Add credits or raise the limit on X.",
  "api-refused":
    "Couldn’t read this X post because the paid X API refused the request. Check your X developer account or try again later.",
  "api-unreachable": "The X API doesn’t answer.",
  "api-answer-unreadable":
    "Couldn’t read this X post because the paid X API gave no readable answer. Try again later.",
  "api-not-repeated":
    "The paid read of this X post didn’t finish. Threadsift didn’t repeat it by itself, because X may have counted it already and could bill it again. Choose Try again to pay for another read.",
  "api-replies-over-limit":
    "The X post was saved without some of its follow-up posts, replies or quoted posts because the paid X API limit was reached. The day limit resets at 00:00 UTC. If the item limit was reached, raise it under X posts in Settings.",
  "api-replies-rate-limited":
    "The X post was saved without some of its follow-up posts, replies or quoted posts because X limited requests.",
  "api-replies-out-of-credits":
    "The X post was saved without some of its follow-up posts, replies or quoted posts because your X account ran out of credits or hit its spending limit. Add credits or raise the limit on X.",
  "api-replies-refused":
    "The X post was saved without some of its follow-up posts, replies or quoted posts because the paid X API refused a request. Check the saved token under X posts in Settings and your X developer account.",
  "api-replies-unanswered":
    "The X post was saved without some of its follow-up posts, replies or quoted posts because the paid read didn’t finish.",
} as const;

export const X_API_KEPT_NOTICES = {
  "api-replies-over-limit":
    "Couldn’t refresh this X post because the paid X API limit was reached. Threadsift kept the saved copy. The day limit resets at 00:00 UTC. If the item limit was reached, raise it under X posts in Settings.",
  "api-replies-rate-limited":
    "Couldn’t refresh this X post because X limited requests. Threadsift kept the saved copy.",
  "api-replies-out-of-credits":
    "Couldn’t refresh this X post because your X account ran out of credits or hit its spending limit. Threadsift kept the saved copy. Add credits or raise the limit on X.",
  "api-replies-refused":
    "Couldn’t refresh this X post because the paid X API refused a request. Threadsift kept the saved copy. Check the saved token under X posts in Settings and your X developer account.",
  "api-replies-unanswered":
    "Couldn’t refresh this X post because the paid read didn’t finish. Threadsift kept the saved copy.",
} as const satisfies Readonly<Record<XStoppedReadNote, string>>;

export const USD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 6,
});

export const xAmount = (micros: number) => USD.format(micros / MICROS_PER_USD);

export function dayHelp(spend: Readonly<XApiSettingsView>) {
  return filled(X_API_TEXT.dayHelp, { spent: xAmount(spend.today.micros) });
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
  "api-rate-limited": "X is limiting requests. Press Verify token again later.",
  "api-refused":
    "X refused the balance request. Check your developer app’s access in X’s developer console.",
  "api-unreachable": "Couldn’t reach X. Check the network connection and try again.",
  "api-answer-refused":
    "Threadsift couldn’t read X’s balance answer. Press Verify token again later.",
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
  "upload-refused": "X refused the list of post IDs.",
  "upload-expired": "Sending the list of post IDs to X timed out.",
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

const CHECK_LIMIT_TEXT = {
  tooSmall: [
    "The daily check limit is too small to check your stored X post. Raise it to {limit}.",
    "The daily check limit is too small to check any X post. Raise it to {limit} to check all {count} each day. From {least}, the check goes over several days.",
  ],
  tooSmallForMany:
    "The daily check limit is too small to check any X post. From {least}, the check goes over several days. Even the highest limit, {highest}, doesn’t check all {count} each day.",
  orMore: "{limit} or more",
  overDays:
    "The daily check limit pays for {paid} of {count} stored X posts a day, so checking all of them takes about {days} days.",
  allDaily: "A limit of {limit} checks all of them each day.",
  neverDaily: "Even the highest limit, {highest}, doesn’t check all of them each day.",
  roomAgain: "The daily check limit has room for the next try.",
} as const;

const SPARE_MICROS = MICROS_PER_USD / 2;

function limitToSet(needMicros: number): string {
  const spared = Math.ceil((needMicros + SPARE_MICROS) / MICROS_PER_USD) * MICROS_PER_USD;

  return spared < X_API_CHECK_LIMIT_MAX_MICROS
    ? filled(CHECK_LIMIT_TEXT.orMore, { limit: xAmount(spared) })
    : xAmount(X_API_CHECK_LIMIT_MAX_MICROS);
}

function fitsNoCheckLimit(posts: number): boolean {
  return batchNeedMicros(posts) > X_API_CHECK_LIMIT_MAX_MICROS;
}

export function overDaysText(posts: number, limitMicros: number): string {
  const paid = postsPaidBy(limitMicros);

  if (paid === 0 || paid >= posts) return "";

  return [
    filled(CHECK_LIMIT_TEXT.overDays, {
      paid: groupedNumber(paid),
      count: groupedNumber(posts),
      days: groupedNumber(Math.ceil(posts / paid)),
    }),
    fitsNoCheckLimit(posts)
      ? filled(CHECK_LIMIT_TEXT.neverDaily, { highest: xAmount(X_API_CHECK_LIMIT_MAX_MICROS) })
      : filled(CHECK_LIMIT_TEXT.allDaily, { limit: limitToSet(batchNeedMicros(posts)) }),
  ].join(" ");
}

function tooSmallText(posts: number): string {
  const least = xAmount(batchNeedMicros(1));

  return fitsNoCheckLimit(posts)
    ? filled(CHECK_LIMIT_TEXT.tooSmallForMany, {
        count: groupedNumber(posts),
        least,
        highest: xAmount(X_API_CHECK_LIMIT_MAX_MICROS),
      })
    : plural(posts, ...CHECK_LIMIT_TEXT.tooSmall, {
        limit: limitToSet(batchNeedMicros(posts)),
        least,
      });
}

interface CheckBudget {
  readonly posts: number;
  readonly limitMicros: number;
  readonly spentMicros: number;
}

export function dailyCheckReason(
  reason: XCheckFailure,
  { posts, limitMicros, spentMicros }: CheckBudget,
): string {
  if (reason !== "over-limit") return CHECK_REASONS[reason];

  if (postsPaidBy(limitMicros) === 0) return tooSmallText(posts);

  return postsPaidBy(limitMicros - spentMicros) > 0
    ? CHECK_LIMIT_TEXT.roomAgain
    : [CHECK_REASONS[reason], overDaysText(posts, limitMicros)]
        .filter((text) => text !== "")
        .join(" ");
}

export function checkLimitHelp(spend: Readonly<XApiSettingsView>) {
  return filled(X_API_TEXT.checkLimitHelp, {
    spent: xAmount(spend.check.spentTodayMicros),
    total: xAmount(spend.dayLimitMicros + spend.checkLimitMicros),
  });
}
