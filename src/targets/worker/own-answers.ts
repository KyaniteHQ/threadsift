import { originPolicyOf, unlistedPart } from "../../features/access/core/own-origin.ts";
import { isDocumentPath } from "../../http/document-path.ts";
import { NO_INDEX_HEADERS } from "../../http/web-headers.ts";
import { publicOriginOf } from "../shared/public-origin.ts";
import { settingVariablesOf } from "../shared/settings.ts";
import type { Env } from "./ports.ts";

export function refusedHost(request: Request, env: Env): Response | null {
  const policy = originPolicyOf(publicOriginOf(settingVariablesOf(env).THREADSIFT_PUBLIC_ORIGIN));

  const other =
    policy.publicOrigin !== null &&
    unlistedPart(policy, {
      origin: undefined,
      fetchSite: undefined,
      urlHost: new URL(request.url).host,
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

  for (const [name, value] of Object.entries(NO_INDEX_HEADERS)) answer.headers.set(name, value);

  return answer;
}
