import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";

import { Instance, SECRET_KEY } from "./instance.ts";
import { listening } from "./loopback-server.ts";
import { ROOT_ID, lookup, post } from "./x-api-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { xClient } from "./x-thread-client.ts";

describe("a read through the X API that stops short", () => {
  it("saves the post it already read when the reply search fails", async (t) => {
    const server = await listening((request: Request) =>
      new URL(request.url).pathname === `/2/tweets/${ROOT_ID}`
        ? Response.json(lookup(post({ id: ROOT_ID, text: "The post itself.", replyCount: 2 })))
        : new Response(null, { status: 503 }),
    );

    t.onTestFinished(() => server.stop());

    const instance = await Instance.start({ secretKey: SECRET_KEY, xApiOrigin: server.url });

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" });

    const saved = await xClient(instance).saved({ url: xAddressOf(ROOT_ID) });

    await instance.settledItem(saved.id);

    const { postText, xNote } = await instance.detail(saved.id);

    assert.deepEqual([postText, xNote], ["The post itself.", "api-replies-unanswered"]);
  });

  it("keeps the X API Bearer token out of the line it logs for a request that failed", async (t) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    await instance.send("PUT", "/api/settings/x-api", { token: "synthetic-bearer" });
    await instance.send("POST", "/api/settings/x-api/verify");

    const lines = logged.mock.calls.map(String);

    assert.ok(lines.some((line) => line.includes("x-api-request-failed")));
    assert.ok(lines.every((line) => !line.includes("synthetic-bearer")));
  });
});
