import { originPolicyOf, unlistedPart } from "../../features/access/core/own-origin.ts";
import type { OriginPolicy } from "../../features/access/core/own-origin.ts";
import { isDocumentPath } from "../../http/document-path.ts";
import { applyHeaders } from "../../http/response-headers.ts";
import { NO_INDEX_HEADERS } from "../../http/web-headers.ts";
import { publicOriginOf } from "../shared/public-origin.ts";
import { settingVariablesOf } from "../shared/settings.ts";
import type { Env } from "./ports.ts";

const POLICIES = new WeakMap<Env, OriginPolicy>();

function policyOf(env: Env): OriginPolicy {
  const known = POLICIES.get(env);

  if (known !== undefined) return known;

  const created = originPolicyOf(publicOriginOf(settingVariablesOf(env).THREADSIFT_PUBLIC_ORIGIN));

  POLICIES.set(env, created);

  return created;
}

export function refusedHost(request: Request, env: Env, urlHost: string): Response | null {
  const policy = policyOf(env);

  const other =
    policy.publicOrigin !== null &&
    unlistedPart(policy, {
      origin: undefined,
      fetchSite: undefined,
      urlHost,
      headerHost: request.headers.get("host") ?? undefined,
    }) === "host";

  return other ? Response.json({ error: "Host not allowed" }, { status: 403 }) : null;
}

export function serveDocument(request: Request, env: Env): Response | Promise<Response> {
  const { pathname } = new URL(request.url);
  const readsPage = request.method === "GET" || request.method === "HEAD";

  if (readsPage && isDocumentPath(pathname)) {
    return env.ASSETS.fetch(new Request(new URL("/", request.url), request));
  }

  return new Response("404 Not Found", { status: 404 });
}

export function unindexed(response: Response): Response {
  const answer = new Response(response.body, response);

  applyHeaders(answer, NO_INDEX_HEADERS);

  return answer;
}
