import { z } from "zod";

import type { StoreAnswer } from "./extension-store-access.ts";
import { describeAnswer, storeErrorFields } from "./extension-store-error.ts";

const SIGNATURE_WORDS = /signature|signed|verif|public key|\bkey\b/iu;
const VERSION_WORDS = /version/iu;
const AUTH_STATUSES = new Set([401, 403]);

export type RefusalOutcome =
  | "refused-for-version"
  | "refused-for-signature"
  | "inconclusive"
  | "accepted";

export interface RefusalResult {
  readonly outcome: RefusalOutcome;
  readonly detail: string;
}

const UploadReplySchema = z.object({ uploadState: z.string().optional() });

function uploadState(answer: Readonly<StoreAnswer>): string | undefined {
  try {
    const parsed = UploadReplySchema.safeParse(JSON.parse(answer.text));
    return parsed.success ? parsed.data.uploadState : undefined;
  } catch {
    return undefined;
  }
}

function refusedFor(reason: string): RefusalOutcome {
  if (SIGNATURE_WORDS.test(reason)) return "refused-for-signature";
  return VERSION_WORDS.test(reason) ? "refused-for-version" : "inconclusive";
}

export function judgeUpload(answer: Readonly<StoreAnswer>): RefusalResult | undefined {
  const state = uploadState(answer);
  const reason = storeErrorFields(answer)
    .map((field) => field.value)
    .join(" ");
  const result = (outcome: RefusalOutcome): RefusalResult => ({
    outcome,
    detail: describeAnswer(answer),
  });
  if (AUTH_STATUSES.has(answer.status)) return result("inconclusive");
  if (answer.ok && state === "IN_PROGRESS") return undefined;
  if (answer.ok && state === "SUCCEEDED") return result("accepted");
  if (answer.ok && state !== "FAILED") return result("inconclusive");
  return result(refusedFor(reason));
}

const REPORTS = {
  "refused-for-version": (version, detail) =>
    `PASS: the store refused the upload of ${version}, which it already holds, and its error names the version as the reason (${detail}).`,
  "refused-for-signature": (version, detail) =>
    `FAIL: the store refused the upload of ${version} for its signature or key (${detail}). Check that the opted-in public key is the committed one.`,
  inconclusive: (version, detail) =>
    `INCONCLUSIVE: the store's answer to the upload of ${version} does not settle it: it gives no reason, names neither the version nor the signature, is an authorization error, or the upload did not end in the wait (${detail}). The claim that the store refuses a duplicate version stays open.`,
  accepted: (version, detail) =>
    `FAIL: the store accepted a package of ${version}, which it already holds (${detail}). A draft of ${version} may exist: open the Package tab of the item in the Chrome Developer Dashboard and discard it if it is not the published version.`,
} satisfies Record<RefusalOutcome, (version: string, detail: string) => string>;

export function refusalReport(result: Readonly<RefusalResult>, version: string): string {
  return REPORTS[result.outcome](version, result.detail);
}
