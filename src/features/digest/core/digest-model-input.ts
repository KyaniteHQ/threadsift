import { desc, eq } from "drizzle-orm";

import { isThreadSource } from "../../../core/contract/item-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { threads } from "../../../core/kernel/schema.ts";
import { commentCandidates } from "../../thread/core/thread-selection.ts";
import type { DigestInput } from "./digest-input.ts";
import { digestPrompt } from "./digest-prompt.ts";
import type { CatalogNames, DigestPrompt, LinkedPage } from "./digest-prompt.ts";

async function joinedFollowUps(db: Database, itemId: number): Promise<number> {
  const [newest] = await db
    .select({ followUps: threads.followUps })
    .from(threads)
    .where(eq(threads.itemId, itemId))
    .orderBy(desc(threads.generation))
    .limit(1);

  return newest?.followUps ?? 0;
}

export async function modelInput(
  db: Database,
  item: Readonly<DigestInput>,
  postText: string | null,
  catalog: Readonly<CatalogNames>,
  page: Readonly<LinkedPage> | null,
): Promise<DigestPrompt> {
  const comments = isThreadSource(item.source)
    ? await commentCandidates(db, { itemId: item.id, generation: item.generation })
    : [];

  return digestPrompt(
    {
      title: item.title,
      source: item.source,
      postText,
      authorThread: item.source === "x" && (await joinedFollowUps(db, item.id)) > 0,
    },
    comments,
    catalog,
    page,
  );
}
