import type { DigestFailure } from "../../../core/contract/digest-failure.ts";
import { markDigest, unusableInput } from "../../../core/digest-state/digest-marker.ts";
import { settled } from "../../../core/jobs/job-outcome.ts";
import type { ClaimedItemJob, JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { guardedOutcome } from "../../ai/core/guarded-outcome.ts";
import { readCatalog } from "../../wiki/core/catalog.ts";
import type { Catalog } from "../../wiki/core/catalog.ts";
import { hoppedPage } from "./digest-hop.ts";
import { generationCurrent } from "./digest-input.ts";
import type { DigestInput } from "./digest-input.ts";
import { modelInput } from "./digest-model-input.ts";
import { readDigestText } from "./digest-post-text.ts";
import type { DigestPrompt } from "./digest-prompt.ts";

type ReadyPrompt = Extract<DigestPrompt, { kind: "ready" }>;

type DigestPrepared =
  | { readonly kind: "settled"; readonly outcome: JobOutcome }
  | {
      readonly kind: "ask";
      readonly catalog: Catalog;
      readonly prompt: ReadyPrompt;
    };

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

export function emptyInput(
  db: Database,
  item: Readonly<DigestInput>,
  failure: Extract<DigestFailure, "text-empty" | "provider-unset">,
): JobOutcome {
  return guardedOutcome(db, generationCurrent(item), {
    writes: unusableInput(db, item.id, failure),
  });
}

export async function preparedDigest(
  ports: JobPorts,
  job: Readonly<ClaimedItemJob>,
  item: Readonly<DigestInput>,
  read?: Catalog,
): Promise<DigestPrepared> {
  const filed = await readDigestText(ports, job, item);

  if ("outcome" in filed) return settled(filed.outcome);

  const hop = await hoppedPage(ports, job, item);

  if ("outcome" in hop) return settled(hop.outcome);

  if (hop.page === null && !item.hasContent) {
    return settled(
      emptyInput(ports.db, item, hop.providerUnusable ? "provider-unset" : "text-empty"),
    );
  }

  const catalog =
    read !== undefined && item.linkedUrl === null ? read : await readCatalog(ports.db);
  const prompt = await modelInput(ports.db, item, filed.text, catalog, hop.page);

  if (prompt.kind === "too-large") {
    return settled(refusedInput(ports.db, item, prompt.fixedBytes));
  }

  return { kind: "ask", catalog, prompt };
}
