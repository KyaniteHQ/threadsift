import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  AiSettingsViewSchema,
  CliUnavailableResponseSchema,
} from "../src/core/contract/ai-settings-contract.ts";
import { nodeEnvironment } from "../src/targets/node/environment.ts";
import { AI_PATH } from "./bot-task-fixtures.ts";
import { Instance } from "./instance.ts";
import { warningsDuring } from "./one-hop-fixtures.ts";

const EVERY_VARIABLE = [
  "PORT",
  "DATA_DIR",
  "PATH",
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CODEX_HOME",
  "THREADSIFT_FETCHERS",
  "SETUP_CODE",
  "OWNER_RESET_CODE",
  "THREADSIFT_SECRET_KEY",
  "THREADSIFT_PUBLIC_ORIGIN",
  "THREADSIFT_OPENROUTER_MAX_PRICE_ZERO",
] as const;

const allEmpty = Object.fromEntries(EVERY_VARIABLE.map((name) => [name, ""]));

describe("the container reads operator settings at startup", () => {
  it("treats empty settings as unset and refuses short operator codes", () => {
    assert.deepEqual(nodeEnvironment(allEmpty), nodeEnvironment({}));
    assert.throws(() => nodeEnvironment({ SETUP_CODE: "s".repeat(31) }), {
      message: "SETUP_CODE must be at least 32 characters",
    });
    assert.throws(() => nodeEnvironment({ OWNER_RESET_CODE: "r".repeat(31) }), {
      message: "OWNER_RESET_CODE must be at least 32 characters",
    });
  });
});

const MODELS_PATH = `${AI_PATH}/models`;

async function cliAnswers(variables: Readonly<Record<string, string>>) {
  const instance = await Instance.start({ variables });

  try {
    await instance.setUp();

    const view = await instance.read("GET", AI_PATH, AiSettingsViewSchema);
    const models = async (provider: string) => {
      const answer = await instance.send("POST", MODELS_PATH, { provider });

      return {
        status: answer.status,
        body: CliUnavailableResponseSchema.parse(JSON.parse(answer.body)),
      };
    };

    return {
      offered: view.providers.filter(
        (provider) => provider === "codex" || provider === "claude-code",
      ),
      unavailable: view.unavailable,
      codex: await models("codex"),
      claude: await models("claude-code"),
    };
  } finally {
    await instance.close();
  }
}

describe("Settings names why a CLI Provider is unavailable", () => {
  it("tells a missing program from a refused Codex home", async () => {
    const folder = await mkdtemp(join(tmpdir(), "threadsift-cli-reason-"));

    try {
      const bin = join(folder, "bin");
      const home = join(folder, "home");

      await mkdir(bin);
      await mkdir(home);
      await symlink(process.execPath, join(bin, "codex"));
      await writeFile(join(home, "AGENTS.md"), "owned by someone else");

      const missing = await cliAnswers({ PATH: "" });
      const { warnings, value: refused } = await warningsDuring(() =>
        cliAnswers({ PATH: bin, CODEX_HOME: home }),
      );

      assert.deepEqual(missing.offered, []);
      assert.deepEqual(missing.unavailable, [
        { provider: "claude-code", reason: "binary-missing" },
        { provider: "codex", reason: "binary-missing" },
      ]);
      assert.equal(missing.codex.status, 400);
      assert.equal(missing.codex.body.code, "binary-missing");
      assert.equal(missing.claude.body.code, "binary-missing");

      assert.deepEqual(refused.offered, []);
      assert.deepEqual(refused.unavailable, [
        { provider: "claude-code", reason: "binary-missing" },
        { provider: "codex", reason: "home-refused" },
      ]);
      assert.equal(refused.codex.status, 400);
      assert.equal(refused.codex.body.code, "home-refused");
      assert.notDeepEqual(refused.codex.body, missing.codex.body);
      assert.deepEqual(
        warnings.filter((line) => line.includes("codex-home-refused")),
        [JSON.stringify({ event: "codex-home-refused", path: join(home, "AGENTS.md") })],
      );
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
