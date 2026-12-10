import { eq, exists } from "drizzle-orm";
import { z } from "zod";

import { refusedGithub } from "../../../core/contract/github-contract.ts";
import type {
  GithubRefused,
  GithubSettingsView,
  GithubTokenInput,
  GithubVerifyResult,
} from "../../../core/contract/github-contract.ts";
import { HOP_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";
import type { GuardOutcome, Page } from "../../../core/kernel/fetch-guard.ts";
import { githubSettings } from "../../../core/kernel/github-tables.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { apiPolicy, rejectsToken, requestApi } from "./github-api.ts";
import { writeEndingCooldown } from "./github-cooldown.ts";
import { loadGithubAuth, sealedGithubToken, withCurrentCredential } from "./github-credential.ts";
import type { GithubAuth, TokenPorts } from "./github-credential.ts";
import type { RateLimit } from "./github-rate-limit.ts";

type VerifyPorts = TokenPorts & Pick<Ports, "network">;

type ChangePorts = TokenPorts & Pick<Ports, "jobs">;

const RateLimitSchema = z.object({
  rate: z.object({
    limit: WholeCount,
    remaining: WholeCount,
  }),
});

function viewOf(kind: GithubAuth["kind"], ports: Readonly<TokenPorts>): GithubSettingsView {
  const secretReady = ports.secrets !== null;

  switch (kind) {
    case "anonymous":
      return { token: "none", secretReady };
    case "token":
      return { token: "saved", secretReady };
    case "unreadable":
      return { token: "unreadable", secretReady };
    default: {
      const exhaustive: never = kind;

      return exhaustive;
    }
  }
}

export async function readGithubSettings(ports: Readonly<TokenPorts>): Promise<GithubSettingsView> {
  return viewOf((await loadGithubAuth(ports)).kind, ports);
}

export async function saveGithubToken(
  ports: Readonly<ChangePorts>,
  { token }: Readonly<GithubTokenInput>,
) {
  const { secrets } = ports;

  if (secrets === null) return refusedGithub("secret-missing");

  const row = { id: 1, sealedToken: await sealedGithubToken(secrets, token) };

  await writeEndingCooldown(
    ports,
    ports.db
      .insert(githubSettings)
      .values(row)
      .onConflictDoUpdate({ target: githubSettings.id, set: row }),
  );

  return viewOf("token", ports);
}

export async function removeGithubToken(ports: Readonly<ChangePorts>): Promise<GithubSettingsView> {
  const saved = eq(githubSettings.id, 1);

  await writeEndingCooldown(
    ports,
    ports.db.delete(githubSettings).where(saved),
    exists(ports.db.select({ id: githubSettings.id }).from(githubSettings).where(saved)),
  );

  return viewOf("anonymous", ports);
}

function refusalOf(outcome: Exclude<GuardOutcome<RateLimit>, Page>): GithubRefused {
  if (outcome.kind === "stopped") return refusedGithub("github-error");

  if (outcome.reason === "status") {
    return refusedGithub(
      rejectsToken(outcome) ? "wrong-token" : "github-error",
      outcome.httpStatus,
    );
  }

  return refusedGithub(outcome.reason === "timeout" ? "timeout" : "unreachable");
}

async function verifiedWith(
  ports: Readonly<VerifyPorts>,
  auth: Readonly<GithubAuth>,
  signal: AbortSignal,
): Promise<GithubVerifyResult> {
  if (auth.kind === "anonymous") return refusedGithub("not-configured");

  if (auth.kind === "unreadable") return refusedGithub("secret-missing");

  const outcome = await requestApi(
    { ports, attempts: 0, auth },
    "/rate_limit",
    apiPolicy(auth.token),
    AbortSignal.any([signal, AbortSignal.timeout(HOP_DEADLINE_MS)]),
  );

  if (outcome.kind === "waiting") return refusedGithub("rate-limited");

  if (outcome.kind !== "page") return refusalOf(outcome);

  const limits = parsedJson(RateLimitSchema, outcome.text);

  return outcome.cut || limits === null
    ? refusedGithub("github-error")
    : { kind: "verified", ...limits.rate };
}

export function verifyGithubToken(
  ports: Readonly<VerifyPorts>,
  signal: AbortSignal,
): Promise<GithubVerifyResult> {
  if (ports.secrets === null) return Promise.resolve(refusedGithub("secret-missing"));

  return withCurrentCredential(ports, (auth) => verifiedWith(ports, auth, signal));
}
