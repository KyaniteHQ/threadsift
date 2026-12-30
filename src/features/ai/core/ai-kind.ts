import { and, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { ReadingLanguage } from "../../../core/contract/reading-language.ts";
import { modelAttempt } from "./ai-kind-model.ts";
import type {
  AiKindDeclaration,
  BotOnlyDeclaration,
  BotTaskKind,
  IntakeKind,
} from "./ai-kind-types.ts";
import { loadAiConfig } from "./ai-load.ts";
import { languageHolds } from "./ai-settings-revision.ts";
import { botStep } from "./bot-step.ts";
import { botFace, botOnlyFace } from "./bot-task-kind.ts";

export function defineAiKind<
  Context extends Readonly<{ language: ReadingLanguage }>,
  Result,
  Basis,
>(
  declared: Readonly<Omit<AiKindDeclaration<Context, Result, Basis>, "holds">> & {
    readonly holds?: (context: Context) => SQL;
  },
): BotTaskKind {
  const declaration = {
    ...declared,
    holds: (context: Context) =>
      and(declared.holds?.(context), languageHolds(context.language)) ?? sql`0`,
  };
  const face = botFace(declaration);
  const onModel = modelAttempt(declaration);

  return {
    ...face,
    attempt: async (ports, job) => {
      const ai = await loadAiConfig(ports);

      if (ai.readiness === "bot") return botStep(ports, job, face);

      return onModel(ports, job, ai);
    },
  };
}

export function defineBotOnlyKind<Context>(
  declaration: Readonly<BotOnlyDeclaration<Context>>,
): IntakeKind {
  const face = botOnlyFace(declaration);

  return { ...face, attempt: (ports, job) => botStep(ports, job, face) };
}
