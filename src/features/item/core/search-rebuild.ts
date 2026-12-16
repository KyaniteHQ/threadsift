import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { z } from "zod";

import type { Database } from "../../../core/kernel/database.ts";
import { githubRepos } from "../../../core/kernel/schema.ts";
import type { Repository } from "../../media/core/details.ts";
import {
  commentPartWrites,
  digestPartWrites,
  fetchedPartWrites,
  highlightPartWrites,
  notePartWrites,
  repositoryPartWrites,
} from "./search.ts";

const NamesSchema = z.array(z.string());

export function repositoryText() {
  return sql<string>`trim(coalesce(${githubRepos.description}, '') || char(10) || (select coalesce(group_concat(value, char(10)), '') from json_each(${githubRepos.topics})))`;
}

export function repositoryBody({
  description,
  topics,
}: Readonly<Pick<Repository, "description" | "topics">>): string {
  return `${description ?? ""}\n${topics.join("\n")}`.replaceAll(/^ +| +$/gu, "");
}

export interface RebuiltParts {
  readonly title: string | null;
  readonly postText: string | null;
  readonly digest: Readonly<{ title: string | null; summary: string | null }>;
  readonly tagNames: string;
  readonly repository: string | null;
  readonly comments: ReadonlyArray<string>;
  readonly highlights: string;
  readonly note: string | null;
}

export function rebuiltPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  parts: Readonly<RebuiltParts>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...fetchedPartWrites(db, scope, parts),
    ...digestPartWrites(db, scope, parts.digest, NamesSchema.parse(JSON.parse(parts.tagNames))),
    ...commentPartWrites(db, scope, parts.comments),
    ...repositoryPartWrites(db, scope, parts.repository),
    ...highlightPartWrites(db, scope, NamesSchema.parse(JSON.parse(parts.highlights))),
    ...notePartWrites(db, scope, parts.note),
  ];
}
