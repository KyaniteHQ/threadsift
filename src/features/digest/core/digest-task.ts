import type { AiTaskDefinition } from "../../../core/contract/ai-contract.ts";
import { ModelDigestSchema } from "../../../core/contract/digest-schema.ts";
import type { ModelDigest } from "../../../core/contract/digest-schema.ts";
import type { ReadingLanguage } from "../../../core/contract/reading-language.ts";
import { digestInstructions } from "./digest-instructions.ts";

export const DIGEST_TASK_KIND = "digest";

export function digestTask(language: ReadingLanguage): AiTaskDefinition<ModelDigest> {
  return {
    kind: DIGEST_TASK_KIND,
    instructions: digestInstructions(language),
    schema: ModelDigestSchema,
  };
}
