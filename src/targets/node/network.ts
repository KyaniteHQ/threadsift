import { isUtf8 } from "node:buffer";
import { lookup } from "node:dns";
import { request as httpRequest } from "node:http";
import type { IncomingMessage, RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import { networkInterfaces } from "node:os";
import { pipeline } from "node:stream";
import type { Readable, Transform } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

import { NOTHING } from "../../core/contract/nothing.ts";
import { HOP_DEADLINE_MS } from "../../core/contract/request-waits.ts";
import { reportFailure } from "../../core/kernel/failure-log.ts";
import { NetworkFailure, REQUEST_HEADERS, withCallerHeaders } from "../../core/kernel/network.ts";
import type { Network, RequestHeaders, WireResponse } from "../../core/kernel/network.ts";
import { assertPublicHost, publicAddressesOf } from "../../core/kernel/public-host.ts";
import { networkOver } from "../shared/network-transport.ts";
import type { Exchange } from "../shared/network-transport.ts";

const ACCEPT_ENCODING = "gzip, deflate, br";
const IDENTITY = "identity";
// oxlint-disable-next-line unicorn/text-encoding-identifier-case -- a site writes this label with the dash.
const AS_SENT: ReadonlySet<string> = new Set([IDENTITY, "", "none", "utf-8"]);

const CONNECT_OPTIONS = {
  autoSelectFamilyAttemptTimeout: HOP_DEADLINE_MS,
};

const DECODERS: ReadonlyMap<string, () => Transform> = new Map([
  ["gzip", createGunzip],
  ["x-gzip", createGunzip],
  ["deflate", createInflate],
  ["br", createBrotliDecompress],
]);

type AddressLookup = NonNullable<RequestOptions["lookup"]>;

export function ownAddresses(): ReadonlyArray<string> {
  return Object.values(networkInterfaces()).flatMap(
    (entries) => entries?.map(({ address }) => address) ?? [],
  );
}

const globalAddressesOnly: AddressLookup = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, resolved) => {
    if (error !== null) {
      callback(error, []);

      return;
    }

    let own: ReadonlyArray<string>;
    try {
      own = ownAddresses();
    } catch (cause) {
      reportFailure({ event: "host-interfaces-unreadable", fields: {} }, cause);
      callback(new NetworkFailure("refused", "the host interfaces are unavailable"), []);

      return;
    }

    const verdict = publicAddressesOf(hostname, resolved, own);

    if (verdict.kind === "refused") {
      callback(verdict.failure, []);

      return;
    }

    const [first] = verdict.addresses;

    if (options.all === true) {
      callback(null, verdict.addresses);
    } else {
      callback(null, first.address, first.family);
    }
  });
};

function firstHeader(value: string | ReadonlyArray<string> | undefined): string | null {
  return [value].flat()[0] ?? null;
}

function utf8Address(header: string | null): string | null {
  if (header === null) return null;

  const bytes = Buffer.from(header, "latin1");

  return isUtf8(bytes) ? bytes.toString("utf8") : header;
}

function encodingOf(response: IncomingMessage): string {
  return (response.headers["content-encoding"] ?? IDENTITY).trim().toLowerCase();
}

function decodedBody(response: IncomingMessage, encoding: string): Readable {
  const decoder = DECODERS.get(encoding)?.();

  if (decoder === undefined) return response;

  decoder.on("error", NOTHING);

  return pipeline(response, decoder, NOTHING);
}

function exchange({
  method,
  url,
  headers,
  signal,
  body,
}: Readonly<Exchange>): Promise<WireResponse> {
  return new Promise<WireResponse>((resolve, reject) => {
    assertPublicHost(url, ownAddresses);

    const send = new URL(url).protocol === "https:" ? httpsRequest : httpRequest;

    const request = send(
      url,
      {
        method,
        headers,
        lookup: globalAddressesOnly,
        ...CONNECT_OPTIONS,
        signal,
        agent: false,
      },
      (response) => {
        const encoding = encodingOf(response);

        if (!AS_SENT.has(encoding) && !DECODERS.has(encoding)) {
          response.destroy();
          reject(new Error(`unsupported content-encoding ${encoding}`));

          return;
        }

        resolve({
          status: response.statusCode ?? 0,
          header: (name) => {
            const value = firstHeader(response.headers[name]);

            return name === "location" ? utf8Address(value) : value;
          },
          body: decodedBody(response, encoding),
        });
      },
    );

    request.on("error", (error: NodeJS.ErrnoException) => {
      reject(error.code === "ETIMEDOUT" ? new NetworkFailure("timeout", error.message) : error);
    });
    request.end(body);
  });
}

const withEncodings = (caller: RequestHeaders): RequestHeaders =>
  withCallerHeaders({ ...REQUEST_HEADERS, "accept-encoding": ACCEPT_ENCODING }, caller);

export const nodeNetwork: Network = networkOver({
  getHeaders: withEncodings,
  send: exchange,
});
