import {
  RedditAccountSaveResponseSchema,
  RedditAccountViewSchema,
  RedditVerifySchema,
} from "../../../src/core/contract/reddit-account-contract.ts";
import { del, parsedFrom, post, resultFrom } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE_MS, REQUEST_WRITE_DEADLINE_MS } from "../base/write-deadlines.ts";
import { savedSetting } from "./setting-save.ts";

const ENDPOINT = "/api/settings/reddit-account";

export function fetchRedditAccount(signal?: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, RedditAccountViewSchema, { signal });
}

export function saveRedditAccount(session: string) {
  return savedSetting(ENDPOINT, RedditAccountSaveResponseSchema, { session });
}

export function verifyRedditAccount() {
  return resultFrom(post(REQUEST_WRITE_DEADLINE_MS), `${ENDPOINT}/verify`, RedditVerifySchema);
}

export function removeRedditAccount() {
  return parsedFrom(del(DATABASE_WRITE_DEADLINE_MS), ENDPOINT, RedditAccountViewSchema);
}
