import { eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Repository } from "../../../core/contract/item-detail-wire.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { githubRepos, items } from "../../../core/schema/schema.ts";
import type { Fetched } from "../../source/core/details.ts";
import { itemPartsDropped, repositoryPartWrites } from "./search.ts";

export const REPOSITORY_COLUMNS = {
  description: githubRepos.description,
  stars: githubRepos.stars,
  language: githubRepos.language,
  license: githubRepos.license,
  topics: githubRepos.topics,
  pushedAt: githubRepos.pushedAt,
};

export function repositoryWrites(
  db: Database,
  itemId: number,
  repository: Readonly<Repository>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    db
      .insert(githubRepos)
      .values({ itemId, ...repository })
      .onConflictDoUpdate({ target: githubRepos.itemId, set: repository }),
    ...repositoryPartWrites(db, eq(items.id, itemId), repository),
  ];
}

export function repositoryDropped(
  db: Database,
  itemId: number,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    db.delete(githubRepos).where(eq(githubRepos.itemId, itemId)),
    itemPartsDropped(db, eq(items.id, itemId), ["repository"]),
  ];
}

export function fetchedRepository(fetched: Readonly<Fetched>): Repository | null {
  if (fetched.status !== "ok") return null;

  const { content } = fetched.found;

  return content?.kind === "github-repo" ? content.repository : null;
}
