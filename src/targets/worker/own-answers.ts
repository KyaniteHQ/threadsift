import { isDocumentPath } from "../../http/document-path.ts";
import { applyHeaders } from "../../http/response-headers.ts";
import { NO_INDEX_HEADERS } from "../../http/web-headers.ts";
import { publicOriginOf } from "../shared/public-origin.ts";
import { settingVariablesOf } from "../shared/settings.ts";
import type { Env } from "./ports.ts";

function hostsOf(publicOrigin: string): ReadonlySet<string> {
  const { host, hostname, port, protocol } = new URL(publicOrigin);
  const defaultPort = protocol === "https:" ? "443" : "80";

  return new Set([host, `${hostname}:${port === "" ? defaultPort : port}`]);
}

export function refusedHost(request: Request, env: Env, urlHost: string): Response | null {
  const publicOrigin = publicOriginOf(settingVariablesOf(env).THREADSIFT_PUBLIC_ORIGIN);

  if (publicOrigin === null) return null;

  const own = hostsOf(publicOrigin);
  const named = [urlHost, request.headers.get("host") ?? urlHost];

  return named.every((host) => own.has(host.toLowerCase()))
    ? null
    : Response.json({ error: "Host not allowed" }, { status: 403 });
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
