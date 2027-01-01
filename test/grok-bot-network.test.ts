import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { NetworkFailure } from "../src/core/kernel/network.ts";
import { publicAddressesOf } from "../src/core/kernel/public-host.ts";
import { nodeNetwork } from "../src/targets/node/network.ts";
import { workerNetwork } from "../src/targets/worker/network.ts";
import { ownRefusedHostName } from "./own-host-name.ts";

const PRIVATE_HOSTS = ["https://127.0.0.1/h", "https://[::1]/h", "https://a.localhost/h"];

describe("each target's post refuses a host that is not public before anything is sent", () => {
  for (const [name, network] of [
    ["the container", nodeNetwork],
    ["the Worker", workerNetwork],
  ] as const) {
    it(`${name} refuses a private literal and a name under .localhost`, async () => {
      await Promise.all(
        PRIVATE_HOSTS.map((url) =>
          assert.rejects(
            network.post(url, "{}", AbortSignal.timeout(2000), {}),
            (error) => error instanceof NetworkFailure && error.reason === "refused",
            url,
          ),
        ),
      );
    });
  }
});

describe("the container's post checks the address a name resolves to when it connects", () => {
  it("keeps only the public addresses of a name that also resolves to private ones", () => {
    const open = { address: "8.8.8.8" };
    const own = "9.9.9.9";
    const resolved = ["10.0.0.5", open.address, "64:ff9b::a00:5", own].map((address) => ({
      address,
    }));

    assert.deepEqual(publicAddressesOf("mixed.test", resolved, [own]), {
      kind: "public",
      addresses: [open],
    });
  });

  it("refuses this machine's own host name when it resolves only to non-global or host interface addresses", async () => {
    const name = await ownRefusedHostName();

    await assert.rejects(
      nodeNetwork.post(`https://${name}/h`, "{}", AbortSignal.timeout(2000), {}),
      (error) => error instanceof NetworkFailure && error.reason === "refused",
    );
  });
});
