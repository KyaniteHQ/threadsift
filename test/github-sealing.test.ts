import assert from "node:assert/strict";
import { it } from "node:test";

import {
  GithubSettingsViewSchema,
  GithubVerifyResultSchema,
} from "../src/core/contract/github-contract.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { Instance } from "./instance.ts";

const SETTINGS = "/api/settings/github";

it("reads a GitHub token on an Instance with no sealing key as no-sealing-key, whether or not a sealed token is stored, and Verify says secret-missing", async () => {
  const other = await sealedSecrets("ab".repeat(32));

  assert.ok(other !== null);

  const bare = await Instance.start();
  const settings = () => bare.read("GET", SETTINGS, GithubSettingsViewSchema);

  try {
    await bare.setUp();
    assert.deepEqual(await settings(), { token: "no-sealing-key" });

    bare.database.exec(
      "insert into github_settings (id, sealed_token) values (1, ?)",
      await other.seal("github_pat_saved", SEALED_AS.githubToken),
    );

    assert.deepEqual(await settings(), { token: "no-sealing-key" });
    assert.deepEqual(await bare.read("POST", `${SETTINGS}/verify`, GithubVerifyResultSchema), {
      kind: "refused",
      reason: "secret-missing",
      status: null,
    });
  } finally {
    await bare.close();
  }
});
