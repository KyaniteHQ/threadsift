import { hasKind } from "../../../core/contract/provider-families.ts";
import { modelAttempt } from "./ai-kind-model.ts";
import type {
  AiJob,
  AiKindDeclaration,
  BotOnlyDeclaration,
  BotTaskKind,
  IntakeKind,
  PlainDeclaration,
} from "./ai-kind-types.ts";
import { loadAiConfig } from "./ai-load.ts";
import { botStep } from "./bot-step.ts";
import { botFace, botOnlyFace } from "./bot-task-kind.ts";

export function defineBasedAiKind<Context, Result, Basis, Job extends AiJob>(
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis, Job>>,
): BotTaskKind<Job> {
  const face = botFace(declaration);
  const onModel = modelAttempt(declaration);

  return {
    ...face,
    attempt: async (ports, job) => {
      const ai = await loadAiConfig(ports);

      if (ai.readiness === "ready" && hasKind("bot", ai)) return botStep(ports, job, face);

      return onModel(ports, job, ai);
    },
  };
}

export function defineAiKind<Context, Result, Job extends AiJob>(
  declaration: Readonly<PlainDeclaration<Context, Result, Job>>,
): BotTaskKind<Job> {
  return defineBasedAiKind({
    ...declaration,
    prepare: async (ports, job: Job) => {
      const prepared = await declaration.prepare(ports, job);

      return prepared.kind === "settled" ? prepared : { ...prepared, basis: undefined };
    },
  });
}

export function defineBotOnlyKind<Context, Job extends AiJob>(
  declaration: Readonly<BotOnlyDeclaration<Context, Job>>,
): IntakeKind<Job> {
  const face = botOnlyFace(declaration);

  return { ...face, attempt: (ports, job) => botStep(ports, job, face) };
}
