import assert from "node:assert/strict";
import { existsSync, mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { it } from "vitest";
import { z } from "zod";

import {
  ANSWERS,
  NO_QUESTIONS,
  OWN_INSTRUCTIONS,
  RUNS_COMMANDS,
  TOOL_SEARCH,
  fakeCodex,
} from "./codex-fixtures.ts";

async function taskWith(fake: { readonly noToolWith: string; readonly without: object }) {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-codex-"));
  const started = join(folder.path, "started");

  const cli = await fakeCodex(folder.path, {
    ...fake,
    exec: `print "$*" > '${started}'; ${ANSWERS}`,
  });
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

  return { outcome, started: existsSync(started) ? readFileSync(started, "utf8") : null };
}

it("a Codex task runs with the switch that leaves Codex no tool", async () => {
  const { outcome, started } = await taskWith({ noToolWith: NO_QUESTIONS, without: TOOL_SEARCH });

  assert.deepEqual(outcome, { kind: "done", result: { title: "Stars" } });
  assert.equal(started?.includes(NO_QUESTIONS), true);
});

it.each([
  { lists: "a tool search, because it wants another switch", without: TOOL_SEARCH },
  { lists: "a tool that runs commands", without: RUNS_COMMANDS },
  { lists: "instructions of its own", without: OWN_INSTRUCTIONS },
])("a Codex task never starts when Codex lists $lists", async ({ without }) => {
  const { outcome, started } = await taskWith({ noToolWith: "tools.another=false", without });

  assert.deepEqual(
    [outcome.kind === "refused" ? outcome.reason : outcome, started],
    ["provider-unavailable", null],
  );
});
