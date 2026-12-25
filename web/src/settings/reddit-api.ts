import { RedditSettingsSchema } from "../../../src/core/contract/reddit-contract.ts";
import type { RedditSettings } from "../../../src/core/contract/reddit-contract.ts";
import { parsedBody, parsedFrom, put } from "../base/calls.ts";
import { RESTORING, callUnlessRestoring, isRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "../base/write-deadlines.ts";

const ENDPOINT = "/api/settings/reddit";

export function fetchRedditSettings(signal?: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, RedditSettingsSchema, { signal });
}

export async function saveRedditSettings(
  input: Readonly<RedditSettings>,
): Promise<RedditSettings | Restoring> {
  const response = await callUnlessRestoring(put(DATABASE_WRITE_DEADLINE_MS), ENDPOINT, {
    json: input,
  });

  return isRestoring(response) ? RESTORING : parsedBody(response, RedditSettingsSchema);
}
