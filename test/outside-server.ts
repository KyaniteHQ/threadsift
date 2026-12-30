import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import type { Network } from "../src/core/kernel/network.ts";
import { listening } from "./loopback-server.ts";

const ASKED_ORIGIN = "x-asked-origin";

interface Asked {
  readonly url: string;
  readonly authorization: string | null;
  readonly cookie: string | null;
}

interface OutsideServer {
  readonly network: Network;
  readonly asked: Array<Asked>;
  readonly stop: () => Promise<void>;
}

export async function outsideServer(
  answer: (url: string) => Promise<Response> | Response,
): Promise<OutsideServer> {
  const asked: Array<Asked> = [];

  const server = await listening((request) => {
    const { pathname, search } = new URL(request.url);
    const url = `${request.headers.get(ASKED_ORIGIN) ?? ""}${pathname}${search}`;

    asked.push({
      url,
      authorization: request.headers.get("authorization"),
      cookie: request.headers.get("cookie"),
    });

    return answer(url);
  });

  const request: Network["request"] = (address, init) => {
    const { origin, pathname, search } = new URL(address);
    const headers = new Headers(init.headers);

    headers.set(ASKED_ORIGIN, origin);

    return fetch(`${server.url}${pathname}${search}`, { ...init, headers, redirect: "manual" });
  };

  const sent = async (url: string, init: Readonly<RequestInit>) =>
    networkResponseOf(wireResponseOf(await request(url, init)));

  return {
    asked,
    stop: server.stop,
    network: {
      request,
      get: (url, signal, headers) => sent(url, { signal, headers }),
      post: (url, body, signal, headers) => sent(url, { method: "POST", body, signal, headers }),
    },
  };
}

export const openWeb = () => outsideServer(() => new Response("The words of a page."));
