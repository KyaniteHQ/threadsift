import assert from "node:assert/strict";
import { lookup } from "node:dns/promises";
import { hostname } from "node:os";

import { isExternalAddress, isRefusedHost } from "../src/core/contract/addresses.ts";
import { ownAddresses } from "../src/targets/node/network.ts";

export async function ownRefusedHostName(): Promise<string> {
  const name = hostname();

  assert.ok(
    !isRefusedHost(name),
    "this test needs a machine whose own host name the app does not refuse by name, as it does localhost",
  );

  const resolved = await lookup(name, { all: true });

  const own = ownAddresses();

  assert.ok(
    resolved.every(({ address }) => !isExternalAddress(address, own)),
    "this test needs a machine whose own host name resolves only to non-global addresses or its own interfaces",
  );

  return name;
}
