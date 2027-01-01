import assert from "node:assert/strict";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, it } from "vitest";
import { z } from "zod";

import { retriesAi } from "../src/core/contract/ai-contract.ts";
import { claudeCode } from "../src/targets/node/claude-code.ts";
import { answerWithin, runProcess } from "../src/targets/node/cli-process.ts";
import { loginStatusOf } from "../src/targets/node/codex-protocol.ts";
import { nodeEnvironment } from "../src/targets/node/environment.ts";
import { Slots } from "../src/targets/node/slots.ts";
import { signInFrom } from "../src/targets/node/slotted-cli.ts";
import type { ExitedEnd } from "../src/targets/node/slotted-cli.ts";
import { withSteppedClock } from "./stepped-clock.ts";

const NO_ALIASES =
  'WARNING: proceeding, even though we could not create PATH aliases: Refusing to create helper binaries under temporary dir "/tmp" (codex_home: AbsolutePathBuf("/tmp/tmp.XINvPv1oxj"))\n';

const finished = (code: number | null, stderr: string, stdout = ""): ExitedEnd => ({
  kind: "exited",
  code,
  stdout,
  stderr,
});

const codexStatus = (end: ExitedEnd) => signInFrom(end, loginStatusOf);

describe("the sign-in state read from a finished probe of a CLI", () => {
  it("reads codex login status by its exit code and its Not logged in line", () => {
    assert.deepEqual(
      [
        codexStatus(finished(0, "")),
        codexStatus(finished(1, `${NO_ALIASES}Not logged in\n`)),
        codexStatus(
          finished(
            1,
            `${NO_ALIASES}Error loading configuration: /tmp/tmp.yuHYnB4iPJ/config.toml:1:6: key with no value, expected \`=\`\n`,
          ),
        ),
        codexStatus(finished(2, "Not logged in\n")),
        codexStatus(finished(1, "")),
      ],
      ["signed-in", "signed-out", "unknown", "unknown", "unknown"],
    );
  });
});

const claudeRecommends = async (version: string) => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-claude-"));

  writeFileSync(join(folder.path, "claude"), `#!/bin/sh\necho "${version} (Claude Code)"\n`, {
    mode: 0o755,
  });

  const cli = await claudeCode(
    { path: folder.path, configDir: undefined, token: undefined, apiKey: undefined },
    new Slots(1),
  );

  return "recommendation" in cli ? (cli.recommendation?.model ?? null) : cli;
};

const FILTERED = "Output blocked by content filtering policy";

const claudeEnds = async (answer: object) => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-claude-"));

  writeFileSync(join(folder.path, "claude"), `#!/bin/sh\necho '${JSON.stringify(answer)}'\n`, {
    mode: 0o755,
  });

  const { operator } = nodeEnvironment({ PATH: folder.path, ANTHROPIC_API_KEY: "quill" });
  const cli = await claudeCode(operator.claude, new Slots(1));
  assert.ok("run" in cli);

  const ended = await cli.run(
    {
      config: { kind: "cli", model: null, effort: undefined },
      instructions: "",
      schema: z.object({}),
      input: "",
    },
    new AbortController().signal,
  );
  assert.ok(ended.kind === "refused");

  return ended;
};

describe("Claude Code as an AI Provider", () => {
  it("is offered with the recommended model from version 2.1.354 on", async () => {
    const versions = ["1.9.999", "2.1.353", "2.1.354", "2.2.0", "3.0.0"];
    const recommended = await Promise.all(versions.map((version) => claudeRecommends(version)));

    assert.deepEqual(
      recommended.map((model) => model !== null),
      [false, false, true, true, true],
    );
  });

  it("is signed in with ANTHROPIC_API_KEY from the environment of the Instance", async () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-claude-"));

    writeFileSync(
      join(folder.path, "claude"),
      '#!/bin/sh\n[ "$ANTHROPIC_API_KEY" = quill ] && in=true || in=false\necho "{\\"loggedIn\\":$in}"\n',
      { mode: 0o755 },
    );

    const signedIn = async (key: string) => {
      const { operator } = nodeEnvironment({ PATH: folder.path, ANTHROPIC_API_KEY: key });
      const cli = await claudeCode(operator.claude, new Slots(1));

      return "signedIn" in cli && (await cli.signedIn());
    };

    assert.deepEqual([await signedIn("quill"), await signedIn("")], [true, false]);
  });

  it.each([
    [400, "Credit balance is too low"],
    [402, "API Error: 402 An issue with your billing or payment information."],
    [400, "API Error: 400 You have reached your specified API usage limits."],
    [400, "API Error: 400 You have reached your specified workspace API usage limits."],
    [429, "API Error: Request rejected (429) You have reached your API usage limits"],
  ])("says that the key fails when nothing is left to spend: %i %s", async (status, result) => {
    const ended = await claudeEnds({ is_error: true, api_error_status: status, result });

    assert.equal(ended.reason, "wrong-key");
  });

  it.each([
    { stop_reason: "refusal", result: "API Error: Safeguards flagged this message" },
    { api_error_status: 400, result: `API Error: 400 ${FILTERED}` },
    { result: `API Error: ${FILTERED}` },
  ])("says that the model refused the text, which no second try helps: %j", async (answer) => {
    const ended = await claudeEnds({ is_error: true, ...answer });

    assert.deepEqual([ended.reason, retriesAi(ended)], ["declined", false]);
  });

  it.each([
    { is_error: false, stop_reason: "end_turn", result: `API Error: 400 ${FILTERED}` },
    { is_error: true, api_error_status: 400, result: `API Error: 400 No text in “${FILTERED}”` },
    { is_error: true, api_error_status: 400, result: `API Error: 400 ${FILTERED} is no field` },
  ])("takes no other answer that names the filter for a refusal: %j", async (answer) => {
    assert.equal((await claudeEnds(answer)).reason, "no-json");
  });
});

it("the answer of a CLI that writes it and ends at once is read whole, also when several run together", async () => {
  const written = "x".repeat(100_000);
  const ends = await Promise.all(
    Array.from({ length: 12 }, () =>
      runProcess(
        {
          binary: "/bin/sh",
          args: ["-c", 'printf "%s" "$ANSWER"'],
          extraEnv: { ANSWER: written },
          cwd: tmpdir(),
          stdin: "",
          stdoutCap: written.length,
          keepStdout: true,
        },
        new AbortController().signal,
      ),
    ),
  );

  assert.deepEqual(
    ends.map((end) => (end.kind === "exited" ? end.stdout.length : end.kind)),
    ends.map(() => written.length),
  );
});

describe("a question to a CLI that does not answer", () => {
  it("is given up after 15 seconds", async () => {
    await withSteppedClock(async (step) => {
      const answers: Array<string> = [];

      void answerWithin(
        new AbortController().signal,
        () => new Promise<string>(() => {}),
        "unknown",
      ).then((answer) => answers.push(answer));
      await step(14_999);
      assert.deepEqual(answers, []);
      await step(1);
      assert.deepEqual(answers, ["unknown"]);
    });
  });
});
