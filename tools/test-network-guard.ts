import { Socket, isIP } from "node:net";
import { hostname } from "node:os";

import { afterEach, beforeAll } from "vitest";
import { z } from "zod";

import { isExternalAddress, isRefusedHost } from "../src/core/contract/addresses.ts";
import { ownAddresses } from "../src/targets/node/network.ts";

const RESERVED_NAME = /\.(?:invalid|test)$/u;
const X_POST_CHECK = "publish.x.com";

interface Connect {
  (this: Socket, ...args: Array<unknown>): Socket;
  refusedHosts?: Array<string>;
}

const ConnectSchema = z.custom<Connect>((value) => typeof value === "function");

const TargetSchema = z.object({ host: z.string() });

function hostOf(args: ReadonlyArray<unknown>): string | undefined {
  const [first, second] = args;

  if (Array.isArray(first)) return hostOf(first);

  return typeof first === "number"
    ? z.string().safeParse(second).data
    : TargetSchema.safeParse(first).data?.host;
}

function isOutside(host: string): boolean {
  return isIP(host) === 0
    ? host !== hostname() && !isRefusedHost(host) && !RESERVED_NAME.test(host)
    : isExternalAddress(host, ownAddresses());
}

function refuseOutsideHosts(connect: Connect): Array<string> {
  const refusedHosts: Array<string> = [];

  const connectInside: Connect = function connectInside(...args) {
    const host = hostOf(args);

    if (host === undefined || !isOutside(host)) return connect.apply(this, args);

    if (host !== X_POST_CHECK) refusedHosts.push(host);

    return this.destroy(new Error(`a test asked ${host}, which is outside this machine`));
  };

  connectInside.refusedHosts = refusedHosts;
  Object.defineProperty(Socket.prototype, "connect", {
    value: connectInside,
    configurable: true,
    writable: true,
  });

  return refusedHosts;
}

const connect = ConnectSchema.parse(
  Object.getOwnPropertyDescriptor(Socket.prototype, "connect")?.value,
);
const refusedHosts = connect.refusedHosts ?? refuseOutsideHosts(connect);

function failForRefusedHosts(): void {
  const hosts = refusedHosts.splice(0);

  if (hosts.length > 0) {
    throw new Error(
      `This test, or one before it in this file, asked ${[...new Set(hosts)].join(", ")}, which is outside this machine. Answer the request with outsideServer, or supply the page with the Paste.`,
    );
  }
}

beforeAll(() => failForRefusedHosts);
afterEach(failForRefusedHosts);
