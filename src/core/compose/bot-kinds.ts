import type { BotTaskKinds } from "../../features/ai/core/bot-task-kinds.ts";
import { tidyKind } from "../../features/catalog/core/tidy-kind.ts";
import { digestKind } from "../../features/digest/core/digest-kind.ts";
import { digestTask } from "../../features/digest/core/digest-task.ts";
import { relatedKind } from "../../features/related/core/related-kind.ts";
import { xIntakeKind } from "../../features/x/core/x-intake.ts";
import { DEFAULT_READING_LANGUAGE } from "../contract/reading-language.ts";

export const BOT_TASK_KINDS = {
  work: {
    digest: digestKind,
    related_pick: relatedKind,
    tidy: tidyKind,
  },
  intake: xIntakeKind,
  sample: digestTask(DEFAULT_READING_LANGUAGE),
} as const satisfies BotTaskKinds;
