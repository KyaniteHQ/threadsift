import assert from "node:assert/strict";

import { Hono } from "hono";
import { afterAll, beforeAll, describe, it } from "vitest";

import { originFetch } from "../src/targets/shared/origin-fetch.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";

describe("the origin fetch follows no redirect", () => {
  let server: Listening;

  beforeAll(async () => {
    const app = new Hono();

    app.get("/moved", (context) => context.redirect("/elsewhere", 302));
    server = await listening(app.fetch);
  });

  afterAll(async () => {
    await server.stop();
  });

  it("returns a redirect answer without following it", async () => {
    const answer = await originFetch(`${server.url}/moved`);

    assert.equal(answer.status, 302);
    assert.equal(answer.headers.get("location"), "/elsewhere");
  });
});
