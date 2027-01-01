import { mkdirSync, writeFileSync, mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import {
  AiSettingsViewSchema,
  VerifyResultSchema,
} from "../src/core/contract/ai-settings-contract.ts";
import { WaitingLinksSchema } from "../src/core/contract/waiting-contract.ts";
import { PLAN_LOGIN, writeFakeCodex } from "./codex-fixtures.ts";
import { VERIFY_PATH, digestMarker } from "./grok-bot-provider-fixtures.ts";
import { Instance } from "./instance.ts";
import { jobLoopIdle } from "./library-fixtures.ts";
import { pastedThread } from "./reader-thread-fixtures.ts";

const POST = "1000000000000001000";

const whenSignedOut = (root: string, then: string, otherwise: string) =>
  `if [ -e '${join(root, "signed-out")}' ]; then ${then}; else ${otherwise}; fi`;

function writeClaude(root: string): string {
  const bin = join(root, "bin");
  const status = whenSignedOut(
    root,
    `echo '{"loggedIn":false}'; exit 1`,
    `echo '{"loggedIn":true}'`,
  );

  mkdirSync(bin);
  writeFileSync(
    join(bin, "claude"),
    `#!/bin/sh
case "$1 $2" in
  "auth status") ${status} ;;
  "-p --output-format") echo '{"is_error":true,"result":"Not logged in · Please run /login"}'; exit 1 ;;
esac
`,
    { mode: 0o755 },
  );

  return bin;
}

const writeCodex = (root: string) =>
  writeFakeCodex(root, {
    login: whenSignedOut(root, "print 'Not logged in' >&2; exit 1", PLAN_LOGIN),
    exec: "exit 1",
  });

it.each([
  { provider: "claude-code", write: writeClaude },
  { provider: "codex", write: writeCodex },
])("the library page says so when $provider is signed out", async ({ provider, write }) => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-signed-out-"));
  await using cleanup = new AsyncDisposableStack();
  const instance = await Instance.start({ variables: { PATH: write(folder.path) } });

  cleanup.defer(() => instance.close());
  await instance.setUp();
  await instance.read("PUT", "/api/settings/ai", AiSettingsViewSchema, {
    provider,
    choice: "cli-defaults",
  });
  writeFileSync(join(folder.path, "signed-out"), "");

  const itemId = await pastedThread(instance, POST);

  await jobLoopIdle(instance);

  const { services } = await instance.read("GET", "/api/waiting-links", WaitingLinksSchema);

  expect(digestMarker(instance, itemId)).toBe("key-refused");
  expect(services).toEqual([{ service: "provider", cause: "key-refused", waiting: 1 }]);
  expect(await instance.read("POST", VERIFY_PATH, VerifyResultSchema)).toMatchObject({
    reason: "signed-out",
  });
});
