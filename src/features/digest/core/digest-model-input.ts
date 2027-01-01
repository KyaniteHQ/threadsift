import { requestBytes } from "../../../core/contract/ai-contract.ts";
import type { ReadingLanguage } from "../../../core/contract/reading-language.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { commentCandidates } from "../../item/core/thread-selection.ts";
import type { DigestInput } from "./digest-input.ts";
import { digestPrompt } from "./digest-prompt.ts";
import type { CatalogNames, DigestPrompt } from "./digest-prompt.ts";
import { digestTask } from "./digest-task.ts";

export interface PromptTerms {
  readonly catalog: CatalogNames;
  readonly language: ReadingLanguage;
}

function withoutNul(text: string): string {
  return text.replaceAll("\0", "");
}

export async function modelInput(
  db: Database,
  item: Readonly<DigestInput>,
  postText: string | null,
  { catalog, language }: PromptTerms,
): Promise<DigestPrompt> {
  const comments =
    item.source === "x"
      ? await commentCandidates(db, { itemId: item.id, generation: item.generation })
      : [];

  return digestPrompt(
    {
      title: item.title === null ? null : withoutNul(item.title),
      source: item.source,
      postText: postText === null ? null : withoutNul(postText),
    },
    comments.map(({ id, parentId, body }) => ({ id, parentId, body: withoutNul(body) })),
    catalog,
    requestBytes(digestTask(language)),
  );
}
