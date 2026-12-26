import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { readOutcome } from "../src/targets/node/codex-protocol.ts";

const ANSWER = z.object({ title: z.string() });

const lines = (...events: ReadonlyArray<object>) =>
  events.map((event) => JSON.stringify(event)).join("\n");

const said = (text: string) => ({ type: "item.completed", item: { type: "agent_message", text } });

const failed = (message: string) => lines({ type: "turn.failed", error: { message } });

const reasonOf = (stdout: string, code: number | null) => {
  const outcome = readOutcome(ANSWER, stdout, code);

  return outcome?.kind === "refused" ? [outcome.reason, outcome.status] : outcome;
};

it("the last message of a finished Codex run is its answer", () => {
  assert.deepEqual(readOutcome(ANSWER, lines(said("Thinking."), said('{"title":"Stars"}')), 0), {
    kind: "done",
    result: { title: "Stars" },
  });
  assert.deepEqual(reasonOf(lines(said("No JSON here.")), 0), ["no-json", null]);
  assert.deepEqual(reasonOf("", 0), ["no-json", null]);
});

it.each([
  { message: "unexpected status 429 Too Many Requests", reason: "provider-busy", status: 429 },
  { message: "unexpected status 401 Unauthorized", reason: "wrong-key", status: 401 },
  { message: "Your token could not be refreshed", reason: "wrong-key", status: null },
  { message: "The 'x' model is not supported", reason: "model-not-found", status: null },
  { message: "You've hit your usage limit.", reason: "provider-busy", status: null },
  { message: "stopped by content_filter", reason: "declined", status: null },
])("a Codex run that fails with “$message” is $reason", ({ message, reason, status }) => {
  assert.deepEqual(reasonOf(failed(message), 1), [reason, status]);
});

it("a Codex run that fails in a way we do not know is left to the caller", () => {
  assert.equal(readOutcome(ANSWER, failed("Something new"), 1), null);
  assert.equal(readOutcome(ANSWER, lines(said('{"title":"Stars"}')), 1), null);
});
