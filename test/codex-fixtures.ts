import assert from "node:assert/strict";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { CAPACITY } from "../src/targets/node/capacity.ts";
import { codexCli } from "../src/targets/node/codex-cli.ts";
import { Slots } from "../src/targets/node/slots.ts";

export const NO_QUESTIONS = "tools.experimental_request_user_input.enabled=false";
export const NO_PICTURES = "--disable image_generation";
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

export const ANSWERS = `print '${JSON.stringify({
  type: "item.completed",
  item: { type: "agent_message", text: '{"title":"Stars"}' },
})}'`;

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

export const TOOL_SEARCH = promptInput(
  [{ type: "tool_search", execution: "client", description: "# Tool discovery" }],
  PERMISSIONS,
);

export const RUNS_COMMANDS = promptInput(
  [{ type: "namespace", name: "functions", tools: [{ type: "custom", name: "exec" }] }],
  PERMISSIONS,
);

export const OWN_INSTRUCTIONS = promptInput([], PERMISSIONS, "# AGENTS.md instructions");

export const PLAN_LOGIN = "print 'Logged in using ChatGPT' >&2";

export interface FakeCodex {
  readonly login?: string;
  readonly noToolWith?: string;
  readonly without?: object;
  readonly exec: string;
}

const PROGRAM = (
  root: string,
  { login = PLAN_LOGIN, noToolWith = NO_QUESTIONS, without = TOOL_SEARCH, exec }: FakeCodex,
) => `#!/bin/sh
print() { printf '%s\\n' "$1"; }
PATH='${process.env["PATH"] ?? ""}'
print "$*" >> '${join(root, "calls")}'
case "$*" in
  "login status") ${login} ;;
  "debug models --bundled") print '${JSON.stringify(CATALOG)}' ;;
  "exec "*)
    while read -r _; do :; done
    ${exec}
    ;;
  *" debug prompt-input "*"${noToolWith}"*) print '${JSON.stringify(NO_TOOL)}' ;;
  *" debug prompt-input "*) print '${JSON.stringify(without)}' ;;
  *) exit 64 ;;
esac
`;

export function callsOf(root: string, kind: "exec " | " debug prompt-input ") {
  return readFileSync(join(root, "calls"), "utf8")
    .split("\n")
    .filter((call) => call.includes(kind));
}

export function writeFakeCodex(root: string, fake: FakeCodex): string {
  const [bin, installed] = [join(root, "bin"), join(root, "lib/node_modules/codex")];

  for (const folder of [bin, installed]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(installed, "codex"), PROGRAM(root, fake), { mode: 0o755 });
  symlinkSync(join(installed, "codex"), join(bin, "codex"));

  return bin;
}

export async function fakeCodex(root: string, fake: FakeCodex) {
  const bin = writeFakeCodex(root, fake);
  const cli = await codexCli(
    { path: bin, home: join(root, "home"), dataDir: root },
    new Slots(CAPACITY.aiTasks.codex),
  );

  assert.ok("run" in cli);

  return cli;
}
