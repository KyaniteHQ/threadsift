import { z } from "zod";

import { AiRefusalSchema } from "./ai-contract.ts";
import type { AiRefusal } from "./ai-contract.ts";

export const DIGEST_FAILURES = [
  "key-refused",
  "provider-down",
  "text-refused",
  "answer-unusable",
  "model-unusable",
  "provider-unset",
  "text-unreadable",
  "text-too-long",
  "text-empty",
  "gave-up",
  "interrupted",
] as const;

export type DigestFailure = (typeof DIGEST_FAILURES)[number];

export const PROVIDER_FAILURES = [
  "provider-down",
  "key-refused",
  "model-unusable",
] as const satisfies ReadonlyArray<DigestFailure>;

export const DigestFailureSchema = z.enum(DIGEST_FAILURES);

export function digestFailureOf(refusal: AiRefusal): DigestFailure {
  switch (refusal) {
    case "wrong-key":
    case "signed-out":
      return "key-refused";
    case "unreachable":
    case "timeout":
    case "provider-busy":
    case "bot-error":
    case "bot-busy":
      return "provider-down";
    case "declined":
      return "text-refused";
    case "no-json":
      return "answer-unusable";
    case "model-not-found":
    case "invalid-effort":
      return "model-unusable";
    case "not-configured":
    case "secret-missing":
    case "provider-unavailable":
    case "cli-not-started":
    case "refused":
      return "provider-unset";
    default:
      return refusal satisfies never;
  }
}

export const DIGEST_FAILURE_OF_REFUSAL = AiRefusalSchema.options.map(
  (refusal) => [refusal, digestFailureOf(refusal)] as const,
);
