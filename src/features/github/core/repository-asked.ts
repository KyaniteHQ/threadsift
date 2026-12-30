import { repositoryRef } from "../../../core/contract/repository-ref.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { apiPolicy, isNotFound, requestApi } from "./github-api.ts";
import { withCurrentCredential } from "./github-credential.ts";
import { pathOf } from "./github-fetch.ts";

export function repositoryAsked(
  ports: Readonly<Pick<Ports, "db" | "secrets" | "network">>,
  normalizedUrl: string,
  deadline: AbortSignal,
): Promise<"found" | "not-found" | "unanswered"> {
  return withCurrentCredential(ports, async (auth) => {
    if (auth.kind !== "token") return "not-found";

    const outcome = await requestApi(
      { ports, attempts: 0, auth },
      pathOf(repositoryRef(normalizedUrl)),
      apiPolicy(auth.token),
      deadline,
    );

    if (outcome.kind === "page") return "found";

    return isNotFound(outcome) ? "not-found" : "unanswered";
  });
}
