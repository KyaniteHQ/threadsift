import { markDigest, unusableInput } from "../../../core/digest-state/digest-marker.ts";
import { settled } from "../../../core/jobs/job-outcome.ts";
import type { ClaimedItemJob, JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { guardedOutcome } from "../../ai/core/guarded-outcome.ts";
import { generationCurrent } from "./digest-input.ts";
import type { DigestInput } from "./digest-input.ts";
import { modelInput } from "./digest-model-input.ts";
import type { PromptTerms } from "./digest-model-input.ts";
import { readDigestText } from "./digest-post-text.ts";
import type { DigestPrompt } from "./digest-prompt.ts";
import { postSize } from "./fitted-digest.ts";
import type { PostSize } from "./fitted-digest.ts";

type ReadyPrompt = Extract<DigestPrompt, { kind: "ready" }>;

type DigestPrepared =
  | { readonly kind: "settled"; readonly outcome: JobOutcome }
  | { readonly kind: "ask"; readonly prompt: ReadyPrompt; readonly post: PostSize };

function refusedInput(db: Database, item: Readonly<DigestInput>, fixedBytes: number): JobOutcome {
  report("digest-input-refused", {
    itemId: item.id,
    reason: "fixed-metadata-over-cap",
    fixedBytes,
  });

  return guardedOutcome(db, generationCurrent(item), {
    writes: [markDigest(db, item.id, "text-too-long")],
  });
}

export function emptyInput(db: Database, item: Readonly<DigestInput>): JobOutcome {
  return guardedOutcome(db, generationCurrent(item), {
    writes: unusableInput(db, item.id, "text-empty"),
  });
}

export async function preparedDigest(
  ports: JobPorts,
  job: Readonly<ClaimedItemJob>,
  item: Readonly<DigestInput>,
  terms: PromptTerms,
): Promise<DigestPrepared> {
  if (!item.hasContent) return settled(emptyInput(ports.db, item));

  const filed = await readDigestText(ports, job, item);

  if ("outcome" in filed) return settled(filed.outcome);

  const prompt = await modelInput(ports.db, item, filed.text, terms);

  if (prompt.kind === "too-large") {
    return settled(refusedInput(ports.db, item, prompt.fixedBytes));
  }

  return { kind: "ask", prompt, post: postSize(filed.text) };
}
