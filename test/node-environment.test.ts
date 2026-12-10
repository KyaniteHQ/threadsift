import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nodeEnvironment } from "../src/targets/node/environment.ts";

const EVERY_VARIABLE = [
  "PORT",
  "DATA_DIR",
  "PATH",
  "GROK_HOME",
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CODEX_HOME",
  "THREADSIFT_FETCHERS",
  "THREADSIFT_GROK_AUTO_UPDATE",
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
