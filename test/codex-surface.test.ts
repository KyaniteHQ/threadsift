import assert from "node:assert/strict";

import { it } from "vitest";

import { surfaceOf } from "../src/targets/node/codex-protocol.ts";

const PERMISSIONS =
  "<permissions instructions>\nFilesystem sandboxing defines which files can be read or written.";

const says = (role: string, ...texts: ReadonlyArray<string>) => ({
  type: "message",
  role,
  content: texts.map((text) => ({ type: "input_text", text })),
});

const recorded = (tools: ReadonlyArray<object>, ...context: ReadonlyArray<string>) =>
  JSON.stringify([
    ...(tools.length === 0 ? [] : [{ type: "additional_tools", role: "developer", tools }]),
    says("developer", "You are Codex, an agent based on GPT-6. You and the user share a workspace"),
    says("developer", ...context),
    says("user", "<environment_context>\n  <shell>zsh</shell>\n</environment_context>"),
    says("user", "Reply with one word."),
  ]);

it("Codex 0.180.0 offers no tool and loads no other text with the arguments of a task", () => {
  assert.deepEqual(surfaceOf(recorded([], PERMISSIONS)), { tools: [], foreignTexts: 0 });
});

it("a tool that Codex 0.180.0 offers is found, also one that waits behind its tool search", () => {
  const search = { type: "tool_search", execution: "client", description: "# Tool discovery" };
  const deferred =
    "<tools>\nDeferred tool namespaces:\n- message_user: Ask the user questions.\n</tools>";

  assert.deepEqual(surfaceOf(recorded([search], PERMISSIONS, deferred)), {
    tools: ["tool_search."],
    foreignTexts: 1,
  });

  const functions = {
    type: "namespace",
    name: "functions",
    tools: [
      { type: "custom", name: "exec" },
      { type: "function", name: "wait" },
      { type: "function", name: "request_user_input" },
    ],
  };

  assert.deepEqual(surfaceOf(recorded([functions], PERMISSIONS)), {
    tools: ["functions.exec", "functions.wait", "functions.request_user_input"],
    foreignTexts: 0,
  });
});
