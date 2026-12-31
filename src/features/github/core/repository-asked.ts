import { z } from "zod";

import { repositoryRef } from "../../../core/contract/repository-ref.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { apiPolicy, isNotFound, requestApi } from "./github-api.ts";
import { withCurrentCredential } from "./github-credential.ts";
import { pathOf } from "./github-fetch.ts";

const VisibilitySchema = z.object({ private: z.boolean().default(false) });

export function repositoryAsked(
  ports: Readonly<Pick<Ports, "db" | "secrets" | "network">>,
  normalizedUrl: string,
  deadline: AbortSignal,
): Promise<"private" | "public" | "not-found" | "unanswered"> {
  return withCurrentCredential(ports, async (auth) => {
    if (auth.kind !== "token") return "not-found";

    const outcome = await requestApi(
      { ports, attempts: 0, auth },
      pathOf(repositoryRef(normalizedUrl)),
      apiPolicy(auth.token),
      deadline,
    );

    if (outcome.kind === "page") {
      return parsedJson(VisibilitySchema, outcome.text)?.private === false ? "public" : "private";
    }

    return isNotFound(outcome) ? "not-found" : "unanswered";
  });
}
