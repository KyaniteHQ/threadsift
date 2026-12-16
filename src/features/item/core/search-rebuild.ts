import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { z } from "zod";

import { NameListSchema } from "../../../core/contract/item-wire.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { highlightPartWrites } from "./search-highlights.ts";
import {
  commentPartWrites,
  digestPartWrites,
  fetchedPartWrites,
  notePartWrites,
  repositoryPartWrites,
} from "./search.ts";

const ExtrasSchema = z.tuple([z.number(), z.number(), z.number(), z.string().nullable()]);

const RepositorySchema = z.tuple([z.string().nullable(), NameListSchema]);

export interface RebuiltParts {
  readonly title: string | null;
  readonly postText: string | null;
  readonly digest: Readonly<{ title: string | null; summary: string | null }>;
  readonly tagNames: string;
  readonly repository: string | null;
  readonly extras: string;
  readonly comments: ReadonlyArray<string>;
  readonly highlights: ReadonlyArray<string>;
}

export function rebuiltPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  parts: Readonly<RebuiltParts>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const [description, topics] = RepositorySchema.parse(
    JSON.parse(parts.repository ?? "[null, []]"),
  );
  const [, , , note] = ExtrasSchema.parse(JSON.parse(parts.extras));

  return [
    ...fetchedPartWrites(db, scope, parts),
    ...digestPartWrites(db, scope, parts.digest, NameListSchema.parse(JSON.parse(parts.tagNames))),
    ...commentPartWrites(db, scope, parts.comments),
    ...repositoryPartWrites(db, scope, parts.repository === null ? null : { description, topics }),
    ...highlightPartWrites(db, scope, parts.highlights),
    ...notePartWrites(db, scope, note),
  ];
}
