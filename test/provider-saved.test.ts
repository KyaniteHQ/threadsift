import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { AiSettingsViewSchema } from "../src/core/contract/ai-settings-contract.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { AI_PATH } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { REFUSED_ADDRESS, saveProvider } from "./library-fixtures.ts";

const keyOf = async (instance: Instance) =>
  (await instance.read("GET", AI_PATH, AiSettingsViewSchema)).key;

describe("the Provider settings report the saved key by whether the Instance can open it", () => {
  const FOREIGN = "ab".repeat(32);

  it("reads no key, a key the sealing key opens and a key it cannot open, each as its own state", async () => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });
    const other = await sealedSecrets(FOREIGN);

    assert.ok(other !== null);

    try {
      await instance.setUp();
      assert.equal(await keyOf(instance), "none");

      await saveProvider(instance);
      assert.equal(await keyOf(instance), "saved");

      instance.database.exec(
        "update settings set sealed_key = ?",
        await other.seal("not-used", SEALED_AS.providerKey, REFUSED_ADDRESS),
      );
      assert.equal(await keyOf(instance), "unreadable");
    } finally {
      await instance.close();
    }
  });

  it("does not open a saved key for another address than the one it was saved for", async () => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await instance.setUp();
      await saveProvider(instance);
      instance.database.exec("update settings set base_url = 'https://another.example/v1'");
      assert.equal(await keyOf(instance), "unreadable");
    } finally {
      await instance.close();
    }
  });

  it("keeps the saved key when the owner changes only the model, and drops it for another address", async () => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await instance.setUp();
      await saveProvider(instance);

      const changed = async (baseUrl: string) => {
        const { status } = await instance.send("PUT", AI_PATH, {
          provider: "openai-compatible",
          baseUrl,
          model: "another",
        });

        assert.equal(status, 200);

        return keyOf(instance);
      };

      assert.equal(await changed(REFUSED_ADDRESS), "saved");
      assert.equal(await changed("http://127.0.0.1:9/v2"), "none");
    } finally {
      await instance.close();
    }
  });
});
