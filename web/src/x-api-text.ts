import {
  MICROS_PER_USD,
  type XApiVerifyRefusal,
  type XApiSettingsView,
} from "../../src/core/contract/x-api-contract.ts";
import { filled } from "./filled.ts";

export const X_API_TEXT = {
  paidLabel: "X API (paid)",
  autoBot: "Auto uses the Grok Bot because it’s ready.",
  autoCli: "Auto uses the grok CLI because it’s installed and no Grok Bot is ready.",
  autoApi:
    "Auto will read pasted X links through the paid X API because only its token is ready. Each item costs at most {item} per UTC day.",
  autoNone: "Auto keeps X links as link-only items because no reader is ready.",
  spend:
    "Paid X API limits are {item} for each item and {day} in total, per UTC day. {spent} is counted today.",
  apiOnly:
    "Only the paid X API reads X links. If it can’t be used, the link stays link-only and the other readers are never tried.",
  workerCli:
    "Cloudflare can’t run the grok CLI, so pasted X links stay link-only. Choose another reader.",
  tokenLabel: "Bearer token",
  tokenNone: "No token saved",
  tokenSaved: "Token saved",
  tokenUnreadable: "Saved token can’t be read",
  missingSecret:
    "This instance has no secret key to encrypt saved tokens, so a Bearer token can’t be saved.",
  saveToken: "Save token",
  removeToken: "Remove token",
  verifyToken: "Verify token",
  saveLimits: "Save limits",
  itemLimit: "Per-item limit (USD)",
  dayLimit: "UTC day limit (USD)",
  verifyCost:
    "Verify token reads the credit balance and counts at most {cost} against the UTC day limit.",
  verified: "The saved Bearer token works. Your paid X API credit balance is {balance}.",
  failed: "Couldn’t complete the action. Try again.",
  noVerify: "Verify token needs a saved Bearer token that Threadsift can read.",
  dayFull: "Verify token can’t run because today’s UTC day limit has less than {cost} left.",
  readsWait:
    "Today’s remaining limit is under the per-item limit. Paid X API reads that need that room wait until the next UTC day.",
  limitsHelp:
    "Enter amounts in USD: 0.10 to 10 per item, and 0.30 to 100 per UTC day. The day limit must be at least the item limit. Use a period or comma, with up to 6 decimal places.",
  itemError:
    "Enter an item limit from 0.10 to 10 USD. Use a period or comma, with up to 6 decimal places.",
  dayError:
    "Enter a UTC day limit from 0.30 to 100 USD that is at least the item limit. Use a period or comma, with up to 6 decimal places.",
  limitsChanged:
    "Couldn’t save the limits because they changed after this form opened. The form now shows the saved limits. Check both and save again.",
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
    "Couldn’t read this X post because no paid X API token is saved. Other readers weren’t tried, and any earlier copy was kept. Open Settings, X posts to save a token or choose another reader.",
  "api-key-unopened":
    "Couldn’t read this X post because the saved paid X API token can’t be opened. Other readers weren’t tried, and any earlier copy was kept. Open Settings, X posts to replace the token or choose another reader.",
  "api-key-rejected":
    "Couldn’t read this X post because the paid X API rejected the saved token. Any earlier copy was kept. Replace the token in Settings, X posts.",
  "api-not-enrolled":
    "Couldn’t read this X post through the paid X API because the X developer app isn’t in the pay-per-use package. Any earlier copy was kept. Enroll it in the pay-per-use package on X, then try again.",
  "api-ip-blocked":
    "Couldn’t read this X post through the paid X API because this instance’s IP address isn’t on your X account allowlist. Any earlier copy was kept. Add the IP address to the allowlist on X, then try again.",
  "api-out-of-credits":
    "Couldn’t read this X post through the paid X API because your X account is out of credits or reached its spending limit. Any earlier copy was kept. Add credits or raise the spending limit on X, then try again.",
  "api-refused":
    "Couldn’t read this X post because the paid X API refused the request. Any earlier copy was kept. Check your X developer account or try again later.",
  "api-unreachable":
    "Couldn’t read this X post because the connection to the paid X API failed. Any earlier copy was kept. Try again later.",
  "api-answer-unreadable":
    "Couldn’t read this X post because the paid X API returned an unreadable response. Any earlier copy was kept. Try again later.",
} as const;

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
