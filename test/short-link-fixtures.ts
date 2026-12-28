import { z } from "zod";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { parseLink } from "../src/core/contract/links.ts";
import type { Existing } from "../src/features/paste/core/item-queue.ts";
import { saveResolved } from "../src/features/paste/core/short-link-save.ts";
import { saveUnresolved } from "../src/features/paste/core/unresolved-save.ts";
import type { Instance } from "./instance.ts";

const AliasSchema = z.object({
  normalized_url: z.string(),
  address: z.string(),
  item_id: z.number(),
});

const JobSchema = z.object({ address: z.string(), state: z.string() });

export const redditPost = (code: string) =>
  `https://www.reddit.com/r/library/comments/${code}/a_post/`;

export const aliasRow = (short: string, address: string, itemId: number) => ({
  normalized_url: parseLink(short).normalizedUrl,
  address,
  item_id: itemId,
});

export const aliasesAt = (instance: Instance, short: string) =>
  instance.database.rows(
    AliasSchema,
    "select normalized_url, address, item_id from item_aliases where normalized_url = ?",
    parseLink(short).normalizedUrl,
  );

export const fetchJobsOf = (instance: Instance, itemId: number) =>
  instance.database.rows(
    JobSchema,
    "select address, state from jobs where item_id = ? and kind = 'fetch' order by id",
    itemId,
  );

export const firstResolved = (
  instance: Instance,
  short: string,
  target: string,
  address = target,
  existing: Existing = "refresh",
) =>
  saveResolved(instance.core, {
    shortLink: parseLink(short).normalizedUrl,
    paste: { originalUrl: short, address, digest: undefined, addedByToken: null },
    link: parseLink(target),
    existing,
  });

export const failedUnder = (instance: Instance, short: string) =>
  saveUnresolved(instance.core, {
    paste: { address: short, addedByToken: null },
    link: parseLink(short),
    fetched: { status: "unresolved" },
    existing: "refresh",
  });

export async function pasteVia(instance: Instance, short: string) {
  const answer = await instance.send("POST", "/api/items", { url: short });

  return { status: answer.status, saved: SavedItemResponseSchema.parse(JSON.parse(answer.body)) };
}
