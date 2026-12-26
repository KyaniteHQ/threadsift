import assert from "node:assert/strict";

import { it } from "vitest";

import { createdJob } from "../src/features/x/core/x-check-wire.ts";
import { listening } from "./loopback-server.ts";

it.each([
  { status: 409, answer: { kind: "conflict" } },
  { status: 401, answer: { kind: "failed", reason: "api-refused" } },
  { status: 404, answer: { kind: "failed", reason: "api-refused" } },
])("a new X check that X answers with $status is $answer.kind", async ({ status, answer }) => {
  const server = await listening(() => Response.json({}, { status }));

  try {
    const wire = {
      request: fetch,
      origin: server.url,
      token: "synthetic",
      signal: new AbortController().signal,
      held: () => Promise.resolve(),
    };

    assert.deepEqual(await createdJob(wire, "threadsift-1"), answer);
  } finally {
    await server.stop();
  }
});
