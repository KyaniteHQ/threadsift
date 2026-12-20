import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { parsedJson } from "../src/core/kernel/parsed-json.ts";
import { signInFrom } from "../src/targets/node/cli-sign-in.ts";
import type { ExitedEnd } from "../src/targets/node/cli-sign-in.ts";
import { loginStatusOf, readOutcome } from "../src/targets/node/codex-protocol.ts";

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

  it("reads a probe that a signal killed as unknown, whatever its output says", () => {
    assert.deepEqual(
      [
        codexStatus(finished(null, "Not logged in\n")),
        signInFrom(finished(null, "", '{"loggedIn":true}'), () => "signed-in"),
      ],
      ["unknown", "unknown"],
    );
  });
});

const failedTurn = (message: string) =>
  readOutcome(z.unknown(), JSON.stringify({ type: "turn.failed", error: { message } }), 1);

describe("the refusal read from a Codex turn that failed", () => {
  it("names the cause a message states and carries a status only when the message holds one", () => {
    assert.deepEqual(
      [
        failedTurn("unexpected status 429 Too Many Requests"),
        failedTurn("Your access token could not be refreshed. Please sign in again."),
        failedTurn("The 'gpt-0' model is not supported when using Codex with a ChatGPT account."),
        failedTurn("You've hit your usage limit."),
      ],
      [
        { kind: "refused", reason: "provider-busy", status: 429 },
        { kind: "refused", reason: "wrong-key", status: null },
        { kind: "refused", reason: "model-not-found", status: null },
        { kind: "refused", reason: "provider-busy", status: null },
      ],
    );
  });
});

describe("parsedJson", () => {
  it("rethrows an exception that a schema transform throws and reads the other bad text as null", () => {
    const Throwing = z.unknown().transform(() => {
      throw new TypeError("transform failed");
    });

    assert.equal(parsedJson(z.object({ name: z.string() }), "{"), null);
    assert.throws(() => parsedJson(Throwing, "1"), { message: "transform failed" });
  });
});
