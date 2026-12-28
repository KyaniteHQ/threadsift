import assert from "node:assert/strict";

import { z } from "zod";

import { LogPageSchema } from "../src/core/contract/log-contract.ts";
import type { Instance } from "./instance.ts";
import { seedProposal } from "./proposal-seed.ts";
import type { SeedState } from "./proposal-seed.ts";

const IdSchema = z.object({ id: z.number() });

const NameSchema = z.object({ name: z.string() });

export function tagId(instance: Instance, name: string): number {
  const [row] = instance.database.rows(IdSchema, "select id from tags where name = ?", name);

  if (row === undefined) throw new Error(`no Tag named ${name}`);

  return row.id;
}

export function tagNames(instance: Instance): ReadonlyArray<string> {
  return instance.database
    .rows(NameSchema, "select name from tags order by id")
    .map(({ name }) => name);
}

export function propose(
  instance: Instance,
  [from, into]: readonly [string, string],
  state: SeedState = "open",
): number {
  return seedProposal(
    instance,
    "tag-merge",
    { fromTagId: tagId(instance, from), intoTagId: tagId(instance, into) },
    { reason: "Same thing.", state },
  );
}

export function seedVolume(
  instance: Instance,
  { items, from }: Readonly<{ items: number; from: number }>,
): void {
  instance.database
    .exec(`with recursive n(i) as (select ${String(from)} union all select i + 1 from n where i < ${String(from + items - 1)})
     insert into items (id, source, kind, normalized_url, original_url, saved_at)
     select 100000 + i, 'other', 'link', 'https://example.com/volume/' || i, 'https://example.com/volume/' || i, i from n`);
  instance.database.exec(
    `with recursive n(i) as (select ${String(from)} union all select i + 1 from n where i < ${String(from + items - 1)})
     insert into digests (id, item_id, title, summary, key_points, generation, created_at)
     select 100000 + i, 100000 + i, 'Volume ' || i, 'Short.', json_array('One point'), 0, 1 from n`,
  );
}

export function linkVolume(
  instance: Instance,
  { tag, items, from }: Readonly<{ tag: string; items: number; from: number }>,
): void {
  instance.database.exec(
    `with recursive n(i) as (select ${String(from)} union all select i + 1 from n where i < ${String(from + items - 1)})
     insert into item_tags (item_id, tag_id) select 100000 + i, ? from n`,
    tagId(instance, tag),
  );
}

const ItemTagsSchema = z.object({ tags: z.string() });

export const accept = (instance: Instance, id: number) =>
  instance.send("POST", `/api/proposals/${String(id)}/accept`);

export function tagsOfItem(instance: Instance, itemId: number): string {
  const [row] = instance.database.rows(
    ItemTagsSchema,
    "select json_group_array(tags.name order by item_tags.rowid) as tags from item_tags join tags on tags.id = item_tags.tag_id where item_tags.item_id = ?",
    itemId,
  );

  assert.ok(row !== undefined);

  return row.tags;
}

export const mergeLines = async (instance: Instance): Promise<ReadonlyArray<string>> =>
  (await instance.read("GET", "/api/log", LogPageSchema)).entries.flatMap((entry) =>
    entry.action === "merge"
      ? [`${entry.from} into ${entry.into} | ${String(entry.items)} Items`]
      : [],
  );
