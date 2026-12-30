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
    { title: item.title, source: item.source, postText },
    comments,
    catalog,
    requestBytes(digestTask(language)),
  );
}
