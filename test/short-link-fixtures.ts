import { z } from "zod";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { parseLink } from "../src/core/contract/links.ts";
import type { Existing } from "../src/features/paste/core/item-queue.ts";
import { linksBegun } from "../src/features/paste/core/links-held.ts";
import { saveOpened } from "../src/features/paste/core/save-link.ts";
import type { Instance } from "./instance.ts";

const AliasSchema = z.object({
  normalized_url: z.string(),
  address: z.string(),
  item_id: z.number(),
});

const JobSchema = z.object({ address: z.string(), state: z.string() });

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

export async function firstResolved(
  { core }: Instance,
  short: string,
  address: string,
  existing: Existing = "refresh",
) {
  const { trying } = await linksBegun(core.db, [short]);

  return saveOpened(
    core,
    { pasted: short, existing, addedByToken: null },
    { kind: "exists", address },
    trying,
  );
}

export async function pasteVia(instance: Instance, short: string) {
  const answer = await instance.send("POST", "/api/v1/items", { url: short });

  return { status: answer.status, saved: SavedItemResponseSchema.parse(JSON.parse(answer.body)) };
}
