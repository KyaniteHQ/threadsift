import assert from "node:assert/strict";

import { z } from "zod";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { aliasedItem } from "../src/core/kernel/link-naming.ts";
import type { AliasedItem } from "../src/core/kernel/link-naming.ts";
import type { ShortLinkResolution } from "../src/features/fetch/core/short-link-resolve.ts";
import type { Existing } from "../src/features/paste/core/item-queue.ts";
import { saveResolution, saveResolved } from "../src/features/paste/core/short-link-save.ts";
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

export const resolvedTo = (address: string): ShortLinkResolution => ({ kind: "resolved", address });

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

export const fetchesAt = (instance: Instance, itemId: number, address: string) =>
  fetchJobsOf(instance, itemId).filter((job) => job.address === address).length;

const aliasOf = (instance: Instance, short: string): Promise<AliasedItem | undefined> =>
  aliasedItem(instance.core.db, parseLink(short).normalizedUrl);

const withoutJobRuns = (instance: Instance) => ({
  ...instance.core,
  jobs: { wake: () => {}, enqueue: () => Promise.resolve() },
});

export const firstResolved = (
  instance: Instance,
  short: string,
  target: string,
  address = target,
  existing: Existing = "refresh",
) =>
  saveResolved(withoutJobRuns(instance), {
    shortLink: parseLink(short).normalizedUrl,
    paste: { originalUrl: short, address, digest: undefined, addedByToken: null },
    link: parseLink(target),
    existing,
    stale: undefined,
  });

export const failedUnder = (instance: Instance, short: string) =>
  saveUnresolved(instance.core, {
    paste: { address: short, addedByToken: null },
    link: parseLink(short),
    fetched: { status: "unresolved" },
    existing: "refresh",
  });

export async function stagedStaleAlias(instance: Instance, short: string) {
  const share = `https://www.reddit.com/r/library/s/${new URL(short).pathname.slice(1)}`;
  const saved = await firstResolved(instance, short, share);

  assert.ok(saved !== null && saved.created, "the share link saves an Item");
  instance.database.exec("update items set reading_progress = 40 where id = ?", saved.item.id);

  return { share, id: saved.item.id };
}

export async function pasteVia(instance: Instance, short: string) {
  const answer = await instance.send("POST", "/api/items", { url: short });

  return { status: answer.status, saved: SavedItemResponseSchema.parse(JSON.parse(answer.body)) };
}

const repastedFrom = (
  instance: Instance,
  short: string,
  resolution: ShortLinkResolution,
  known: AliasedItem | undefined,
  existing: Existing = "refresh",
) =>
  saveResolution(
    withoutJobRuns(instance),
    { pasted: short, digest: undefined, existing, addedByToken: null },
    resolution,
    known,
  );

export async function repasted(
  instance: Instance,
  short: string,
  resolution: ShortLinkResolution,
  existing: Existing = "refresh",
) {
  return repastedFrom(instance, short, resolution, await aliasOf(instance, short), existing);
}
