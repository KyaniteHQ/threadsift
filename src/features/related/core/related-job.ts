import { AI_DEADLINE_MS } from "../../../core/contract/ai-contract.ts";
import { defineItemJob } from "../../../core/kernel/job-spec.ts";
import { relatedKind } from "./related-kind.ts";

export const relatedPickHandler = defineItemJob("related_pick", {
  deadlineMs: AI_DEADLINE_MS,
  blockedBy: ["digest"],
  attempt: relatedKind.attempt,
});
