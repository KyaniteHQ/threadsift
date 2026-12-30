import assert from "node:assert/strict";
import { existsSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { it } from "vitest";
import { z } from "zod";

import { codexCli } from "../src/targets/node/codex-cli.ts";
import { Slots } from "../src/targets/node/slots.ts";

const NO_QUESTIONS = "tools.experimental_request_user_input.enabled=false";
const PERMISSIONS =
  "<permissions instructions>\nFilesystem sandboxing defines which files can be read or written.";

const CATALOG = {
  models: [
    {
      slug: "gpt-6.2-sol",
      priority: 1,
      visibility: "list",
      supported_reasoning_levels: [{ effort: "medium" }],
      apply_patch_tool_type: null,
      shell_type: "default",
      experimental_supported_tools: [],
    },
  ],
};

const ANSWERED = {
  type: "item.completed",
  item: { type: "agent_message", text: '{"title":"Stars"}' },
};

const says = (role: string, ...texts: ReadonlyArray<string>) => ({
  type: "message",
  role,
  content: texts.map((text) => ({ type: "input_text", text })),
});

const promptInput = (tools: ReadonlyArray<object>, ...context: ReadonlyArray<string>) => [
  ...(tools.length === 0 ? [] : [{ type: "additional_tools", role: "developer", tools }]),
  says("developer", "You are Codex, an agent based on GPT-6. You and the user share a workspace"),
  says("developer", ...context),
  says("user", "<environment_context>\n  <shell>zsh</shell>\n</environment_context>"),
  says("user", "Reply with one word."),
];

const NO_TOOL = promptInput([], PERMISSIONS);

const TOOL_SEARCH = promptInput(
  [{ type: "tool_search", execution: "client", description: "# Tool discovery" }],
  PERMISSIONS,
);

const RUNS_COMMANDS = promptInput(
  [{ type: "namespace", name: "functions", tools: [{ type: "custom", name: "exec" }] }],
  PERMISSIONS,
);

const OWN_INSTRUCTIONS = promptInput([], PERMISSIONS, "# AGENTS.md instructions");

interface FakeCodex {
  readonly noToolWith: string;
  readonly without: object;
}

const PROGRAM = ({ noToolWith, without }: FakeCodex, started: string) => `#!/bin/sh
print() { printf '%s\\n' "$1"; }
case "$*" in
  "debug models --bundled") print '${JSON.stringify(CATALOG)}' ;;
  "exec "*)
    print "$*" > '${started}'
    while read -r _; do :; done
    print '${JSON.stringify(ANSWERED)}'
    ;;
  *" debug prompt-input "*"${noToolWith}"*) print '${JSON.stringify(NO_TOOL)}' ;;
  *" debug prompt-input "*) print '${JSON.stringify(without)}' ;;
  *) exit 64 ;;
esac
`;

async function taskWith(fake: FakeCodex) {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-codex-"));
  const started = join(folder.path, "started");

  writeFileSync(join(folder.path, "codex"), PROGRAM(fake, started), { mode: 0o755 });

  const cli = await codexCli(
    { path: folder.path, home: join(folder.path, "home"), dataDir: folder.path },
    new Slots(1),
  );

  assert.ok("run" in cli);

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
