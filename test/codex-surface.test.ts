import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { it } from "vitest";
import { z } from "zod";

import {
  ANSWERS,
  NO_PICTURES,
  NO_QUESTIONS,
  OWN_INSTRUCTIONS,
  RUNS_COMMANDS,
  TOOL_SEARCH,
  callsOf,
  fakeCodex,
} from "./codex-fixtures.ts";

async function taskWith(fake: { readonly noToolWith: string; readonly without: object }) {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-codex-"));
  const cli = await fakeCodex(folder.path, { ...fake, exec: ANSWERS });
  const config = cli.resolve({ provider: "codex", choice: "recommended" });

  assert.ok(config.kind !== "refused");

  const outcome = await cli.run(
    {
      config,
      input: "A page",
      instructions: "Digest it.",
      schema: z.object({ title: z.string() }),
    },
    AbortSignal.timeout(20_000),
  );

  return {
    outcome,
    checks: callsOf(folder.path, " debug prompt-input "),
    runs: callsOf(folder.path, "exec "),
  };
}

it("a Codex task and its check run with the switches that leave Codex no tool", async () => {
  const { outcome, checks, runs } = await taskWith({
    noToolWith: NO_QUESTIONS,
    without: TOOL_SEARCH,
  });

  assert.deepEqual(outcome, { kind: "done", result: { title: "Stars" } });
  assert.deepEqual([checks.length, runs.length], [1, 1]);

  for (const call of [...checks, ...runs]) {
    assert.ok(call.includes(NO_QUESTIONS));
    assert.ok(call.includes(NO_PICTURES));
  }
});

it.each([
  { switches: "both kinds of run", noToolWith: NO_QUESTIONS, passes: true },
  { switches: "a Digest only", noToolWith: NO_PICTURES, passes: false },
])(
  "the check before an update passes a Codex without tools in $switches: $passes",
  async (fake) => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-codex-"));
    const cli = await fakeCodex(folder.path, { ...fake, exec: ANSWERS });

    assert.equal(await cli.surfacesPass(), fake.passes);

    const digest = callsOf(folder.path, " debug prompt-input ").filter((call) =>
      call.includes(NO_PICTURES),
    );

    assert.deepEqual(
      digest.map((call) => call.includes("model_reasoning_effort=medium")),
      [true],
    );
  },
);

it.each([
  { lists: "a tool search, because it wants another switch", without: TOOL_SEARCH },
  { lists: "a tool that runs commands", without: RUNS_COMMANDS },
  { lists: "instructions of its own", without: OWN_INSTRUCTIONS },
])("a Codex task never starts when Codex lists $lists", async ({ without }) => {
  const { outcome, runs } = await taskWith({ noToolWith: "tools.another=false", without });

  assert.deepEqual(
    [outcome.kind === "refused" ? outcome.reason : outcome, runs],
    ["provider-unavailable", []],
  );
});
