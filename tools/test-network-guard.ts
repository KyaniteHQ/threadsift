import { Socket } from "node:net";

import { afterEach, aroundAll } from "vitest";
import { z } from "zod";

import { childNetworkEnvironment, reachOfAddress, reachOfHost } from "./host-reach.ts";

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

function notFound(host: string): Error {
  return Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
}

function refuseOutsideHosts(connect: Connect): Array<string> {
  const refusedHosts: Array<string> = [];

  function refusalOf(host: string): Error {
    if (host !== X_POST_CHECK) refusedHosts.push(host);

    return new Error(`a test asked ${host}, which is outside this machine`);
  }

  const connectInside: Connect = function connectInside(...args) {
    const host = hostOf(args);
    const reach = host === undefined ? "local" : reachOfHost(host);

    if (host !== undefined && reach === "reserved") return this.destroy(notFound(host));

    if (host !== undefined && reach === "outside") return this.destroy(refusalOf(host));

    this.on("lookup", (_error: unknown, address: string | undefined) => {
      if (address !== undefined && reachOfAddress(address) === "outside") {
        this.destroy(refusalOf(address));
      }
    });

    return connect.apply(this, args);
  };

  connectInside.refusedHosts = refusedHosts;
  Object.defineProperty(Socket.prototype, "connect", {
    value: connectInside,
    configurable: true,
    writable: true,
  });

  return refusedHosts;
}

Object.assign(process.env, childNetworkEnvironment());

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

aroundAll(async (runFile) => {
  await runFile();
  failForRefusedHosts();
});
afterEach(failForRefusedHosts);
