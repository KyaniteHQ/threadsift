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
    "Auto reads pasted X links through the paid X API because only its token is ready, for at most {item} per item.",
  autoNone: "Auto keeps X links as link-only items because no reader is ready.",
  spend:
    "Paid X API limits are {item} per item each UTC day and {day} per UTC day, with {spent} counted today.",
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
  invalidLimits:
    "Enter a per-item limit from 0.10 to 10 USD and a UTC day limit from 0.30 to 100 USD. The UTC day limit must be at least the per-item limit.",
  verifyCost:
    "Verify token reads your X API credit balance and counts {cost} against today’s limit.",
  verified: "The saved token works. X API credit balance is {balance}.",
  failed: "Couldn’t complete the action. Try again.",
  noVerify: "Verify token needs a saved Bearer token that Threadsift can read.",
  dayFull: "Verify token can’t run because today’s UTC day limit has less than {cost} left.",
  tokenMissingNote:
    "Couldn’t read this post because the paid X API is the chosen reader and no Bearer token is saved. The other readers weren’t tried. Any earlier copy was kept. Save a Bearer token or change the reader in Settings, X posts, then paste the link again.",
  tokenUnreadableNote:
    "Couldn’t open the saved Bearer token for the paid X API because the instance’s secret key changed or is missing. This post wasn’t read. Any earlier copy was kept. Save the token again or change the reader in Settings, X posts, then paste the link again.",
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
