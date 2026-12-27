import { BlockList, isIP } from "node:net";
import { hostname } from "node:os";

import { ownAddresses } from "../src/targets/node/network.ts";

const RESERVED_NAME = /\.(?:invalid|test)\.?$/iu;
const LOCAL_NAME = /^(?:.+\.)?localhost\.?$/iu;

export type HostReach = "local" | "reserved" | "outside";

export function reachOfAddress(address: string, own = ownAddresses()): HostReach {
  const local = new BlockList();

  local.addSubnet("127.0.0.0", 8);
  local.addAddress("0.0.0.0");
  local.addAddress("::1", "ipv6");
  local.addAddress("::", "ipv6");

  for (const each of own) local.addAddress(each, isIP(each) === 6 ? "ipv6" : "ipv4");

  return local.check(address, isIP(address) === 6 ? "ipv6" : "ipv4") ? "local" : "outside";
}

export function reachOfHost(host: string, own = ownAddresses()): HostReach {
  if (isIP(host) !== 0) return reachOfAddress(host, own);

  if (RESERVED_NAME.test(host)) return "reserved";

  return host === hostname() || LOCAL_NAME.test(host) ? "local" : "outside";
}
