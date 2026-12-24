import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Hono } from "hono";

import { originFetch } from "../src/core/kernel/origin-fetch.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";

describe("the origin fetch follows no redirect", () => {
  let server: Listening;

  before(async () => {
    const app = new Hono();

    app.get("/moved", (context) => context.redirect("/elsewhere", 302));
    server = await listening(app.fetch);
  });

  after(async () => {
    await server.stop();
  });

  it("returns a redirect answer without following it", async () => {
    const answer = await originFetch(`${server.url}/moved`);

    assert.equal(answer.status, 302);
    assert.equal(answer.headers.get("location"), "/elsewhere");
  });
});
