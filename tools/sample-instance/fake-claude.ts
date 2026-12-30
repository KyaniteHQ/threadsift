import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MODELS = JSON.stringify({
  type: "control_response",
  response: {
    subtype: "success",
    response: {
      models: ["opus", "sonnet", "haiku"].map((value) => ({
        value,
        resolvedModel: `claude-${value}-5-6`,
      })),
    },
  },
});

const PROGRAM = (address: string) => `#!/bin/sh
PATH='${process.env["PATH"] ?? ""}'
case "$1 $2" in
  "--version ") echo '2.1.354 (Claude Code)' ;;
  "auth status") echo '{"loggedIn":true}' ;;
  "-p --input-format") echo '${MODELS}' ;;
  *) exec curl --silent --data-binary @- '${address}' ;;
esac
`;

export function writeFakeClaude(folder: string, address: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "claude"), PROGRAM(address), { mode: 0o755 });
}

export const lastLineOf = (prompt: string) => prompt.slice(prompt.lastIndexOf("\n") + 1);

export function fakeAnswer(answer: unknown) {
  return { is_error: false, structured_output: answer, modelUsage: { "claude-sonnet-5-6": {} } };
}

export function fakeFailure(status: number) {
  return { is_error: true, api_error_status: status };
}
