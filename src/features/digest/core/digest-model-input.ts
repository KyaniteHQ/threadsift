import { and, eq } from "drizzle-orm";

import { isThreadSource } from "../../../core/contract/item-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { xPosts } from "../../../core/kernel/schema.ts";
import { commentCandidates } from "../../thread/core/thread-selection.ts";
import type { DigestInput } from "./digest-input.ts";
import { digestPrompt } from "./digest-prompt.ts";
import type { CatalogNames, DigestPrompt, LinkedPage } from "./digest-prompt.ts";

async function joinsFollowUps(db: Database, itemId: number): Promise<boolean> {
  const followUps = await db.$count(
    xPosts,
    and(eq(xPosts.itemId, itemId), eq(xPosts.role, "follow-up")),
  );

  return followUps > 0;
}

export async function modelInput(
  db: Database,
  item: Readonly<DigestInput>,
  postText: string | null,
  catalog: Readonly<CatalogNames>,
  page: Readonly<LinkedPage> | null,
): Promise<DigestPrompt> {
  const [comments, authorThread] = await Promise.all([
    isThreadSource(item.source)
      ? commentCandidates(db, { itemId: item.id, generation: item.generation })
      : [],
    item.source === "x" ? joinsFollowUps(db, item.id) : false,
  ]);

  return digestPrompt(
    {
      title: item.title,
      source: item.source,
      postText,
      authorThread,
    },
    comments,
    catalog,
    page,
  );
}
