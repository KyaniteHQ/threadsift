import {
  NO_COMPRESSION,
  REQUEST_HEADERS,
  networkResponseOf,
  withCallerHeaders,
} from "../../core/kernel/network.ts";
import type { Network, RequestHeaders, WireResponse } from "../../core/kernel/network.ts";
import { assertPublicHost } from "../../core/kernel/public-host.ts";
import { originFetch } from "./origin-fetch.ts";

type Method = "GET" | "POST";

export interface Exchange {
  readonly method: Method;
  readonly url: string;
  readonly headers: RequestHeaders;
  readonly signal: AbortSignal;
  readonly body?: string;
}

const POST_HEADERS: RequestHeaders = { ...REQUEST_HEADERS, ...NO_COMPRESSION };

interface Transport {
  readonly getHeaders: (caller: RequestHeaders) => RequestHeaders;
  readonly send: (exchange: Readonly<Exchange>) => Promise<WireResponse>;
}

export function networkOver({ getHeaders, send }: Readonly<Transport>): Network {
  return {
    request: originFetch,
    get: async (url, signal, caller) => {
      const wire = await send({ method: "GET", url, headers: getHeaders(caller), signal });

      return networkResponseOf(wire);
    },
    post: async (url, body, signal, caller) => {
      assertPublicHost(url);

      const wire = await send({
        method: "POST",
        url,
        headers: withCallerHeaders(POST_HEADERS, caller),
        signal,
        body,
      });

      return networkResponseOf(wire);
    },
  };
}
