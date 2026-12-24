import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { Instance } from "./instance.ts";
import { bearer, createAgentToken, mcpRequest } from "./mcp-client.ts";
import type { AgentToken } from "./mcp-client.ts";

const HOSTED = "https://threadsift.example.com";

const WITH_PORT = "http://localhost:8080";

type Case = readonly [url: string, origin: string | undefined];

function statuses(instance: Instance, token: AgentToken, cases: ReadonlyArray<Case>) {
  return Promise.all(
    cases.map(async ([url, origin]) => {
      const headers = origin === undefined ? bearer(token) : { ...bearer(token), origin };

      return (await mcpRequest(instance, { url, headers })).status;
    }),
  );
}

function without(urls: ReadonlyArray<string>): Array<Case> {
  return urls.map((url) => [url, undefined]);
}

function refusedAll(cases: ReadonlyArray<Case>): Array<number> {
  return cases.map(() => 403);
}

describe("/mcp refuses a Host or Origin that is not the Instance's own, whatever the credentials", () => {
  let local: Instance;
  let localToken: AgentToken;
  let hosted: Instance;
  let hostedToken: AgentToken;
  let withPort: Instance;

  beforeAll(async () => {
    local = await Instance.start();
    await local.setUp();
    localToken = await createAgentToken(local, "local");
    hosted = await Instance.start({ publicOrigin: HOSTED });
    await hosted.setUp();
    hostedToken = await createAgentToken(hosted, "hosted");
    withPort = await Instance.start({ publicOrigin: WITH_PORT });
    await withPort.setUp();
    await createAgentToken(withPort, "with port");
  });

  afterAll(async () => {
    await local.close();
    await hosted.close();
    await withPort.close();
  });

  it("refuses a Host that is not loopback, with no Origin and with a matching attacker Origin", async () => {
    const hosts = [
      "http://evil.example/mcp",
      "http://localhost.evil.example/mcp",
      "http://127.0.0.1.evil.example/mcp",
      "https://threadsift.example.com/mcp",
      "http://192.168.1.20:8080/mcp",
    ];

    const withOwnOrigin: Array<Case> = hosts.map((url) => [url, new URL(url).origin]);

    assert.deepEqual(await statuses(local, localToken, without(hosts)), refusedAll(without(hosts)));
    assert.deepEqual(await statuses(local, localToken, withOwnOrigin), refusedAll(withOwnOrigin));
  });

  it("accepts only the configured host when a public origin is set", async () => {
    assert.deepEqual(
      await statuses(
        hosted,
        hostedToken,
        without([
          "https://threadsift.example.com/mcp",
          "https://THREADSIFT.example.com/mcp",
          "https://threadsift.example.com:8443/mcp",
          "https://evil.example/mcp",
          "http://localhost/mcp",
          "https://sub.threadsift.example.com/mcp",
        ]),
      ),
      [200, 200, 403, 403, 403, 403],
    );
  });

  it("accepts only the whole configured origin when a public origin is set", async () => {
    const url = "https://threadsift.example.com/mcp";

    assert.deepEqual(
      await statuses(hosted, hostedToken, [
        [url, HOSTED],
        [url, "http://threadsift.example.com"],
        [url, "https://threadsift.example.com:8443"],
        [url, "https://evil.example"],
        [url, "https://evil.example/mcp"],
        [url, "null"],
        [url, "http://localhost"],
        ["https://evil.example/mcp", "https://evil.example"],
      ]),
      [200, 403, 403, 403, 403, 403, 403, 403],
    );
  });
});
