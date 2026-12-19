import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { AiSettingsViewSchema } from "../src/core/contract/ai-settings-contract.ts";
import { ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
import { SEALED_AS, sealedSecrets } from "../src/core/kernel/sealed-secret.ts";
import { verifyUnavailable } from "../web/src/use-ai-form.ts";
import { AI_PATH, botInstance, saveBot, selectGrokBot } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { REFUSED_ADDRESS, saveProvider } from "./library-fixtures.ts";

describe("the Proposals page reports the Provider selected in settings", () => {
  it("reports a model Provider with and without Grok Bot settings", async () => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await instance.setUp();
      const page = () => instance.read("GET", "/api/proposals", ProposalPageSchema);

      assert.equal((await page()).provider, false);
      await saveProvider(instance);
      assert.equal((await page()).provider, true);
      await saveBot(instance);
      assert.equal((await page()).provider, true);
      await selectGrokBot(instance);
      assert.equal((await page()).provider, true);
    } finally {
      await instance.close();
    }
  });

  it("makes the Proposals page answer provider false until Grok Bot is chosen and true after", async () => {
    const instance = await botInstance();

    try {
      const before = await instance.read("GET", "/api/proposals", ProposalPageSchema);

      assert.equal(before.provider, false);

      await selectGrokBot(instance);

      const after = await instance.read("GET", "/api/proposals", ProposalPageSchema);

      assert.equal(after.provider, true);
    } finally {
      await instance.close();
    }
  });
});

const COMPATIBLE = {
  provider: "openai-compatible",
  baseUrl: "http://127.0.0.1:9/v1",
  model: "offline",
};

const StoredColumns = z.object({
  sealed_key: z.string().nullable(),
  model: z.string().nullable(),
  cli_choice: z.string().nullable(),
});

const storedColumns = (instance: Instance) =>
  instance.database.rows(StoredColumns, "select sealed_key, model, cli_choice from settings");

describe("the saved Provider keeps a missing key and a missing model as NULL and names its family", () => {
  it("stores a compatible Provider saved without a key with no key and no CLI choice", async () => {
    const instance = await Instance.start();

    try {
      await instance.setUp();

      const saved = await instance.send("PUT", AI_PATH, COMPATIBLE);

      assert.equal(saved.status, 200, saved.body);
      assert.deepEqual(storedColumns(instance), [
        { sealed_key: null, model: "offline", cli_choice: null },
      ]);
      const view = await instance.read("GET", AI_PATH, AiSettingsViewSchema);

      assert.deepEqual(view.settings, { family: "http", ...COMPATIBLE });
      assert.equal(view.key, "no-sealing-key");
      assert.equal(view.keySaved, false);
      assert.equal(verifyUnavailable(view), null);
    } finally {
      await instance.close();
    }
  });

  it("views a CLI Provider row that names no model by its choice and its effort", async () => {
    const instance = await Instance.start();
    const view = async () => (await instance.read("GET", AI_PATH, AiSettingsViewSchema)).settings;

    try {
      await instance.setUp();
      instance.database.exec(
        "insert into settings (id, provider, cli_choice) values (1, 'codex', 'cli-defaults')",
      );
      assert.deepEqual(await view(), { family: "cli", provider: "codex", choice: "cli-defaults" });

      instance.database.exec(
        "update settings set provider = 'claude-code', cli_choice = 'custom', effort = 'high'",
      );
      assert.deepEqual(await view(), {
        family: "cli",
        provider: "claude-code",
        choice: "custom",
        effort: "high",
      });
    } finally {
      await instance.close();
    }
  });

  it("gives Verify the reason a saved Claude Code cannot start when its program is gone", async () => {
    const instance = await Instance.start({ variables: { PATH: "" } });

    try {
      await instance.setUp();
      instance.database.exec(
        "insert into settings (id, provider, cli_choice, effort) values (1, 'claude-code', 'custom', 'high')",
      );

      assert.equal(
        verifyUnavailable(await instance.read("GET", AI_PATH, AiSettingsViewSchema)),
        "Claude Code isn’t available: the claude program isn’t on this instance’s PATH. Install it in the container, then restart the container.",
      );
    } finally {
      await instance.close();
    }
  });
});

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

  it("reads a saved key as no-sealing-key on an Instance with no sealing key", async () => {
    const instance = await Instance.start();
    const other = await sealedSecrets(FOREIGN);

    assert.ok(other !== null);

    try {
      await instance.setUp();
      instance.database.exec(
        "insert into settings (id, provider, base_url, model, sealed_key) values (1, 'openai-compatible', ?, 'offline', ?)",
        REFUSED_ADDRESS,
        await other.seal("not-used", SEALED_AS.providerKey, REFUSED_ADDRESS),
      );
      const view = await instance.read("GET", AI_PATH, AiSettingsViewSchema);

      assert.equal(view.key, "no-sealing-key");
      assert.match(verifyUnavailable(view) ?? "", /THREADSIFT_SECRET_KEY is missing/u);
      assert.equal(view.keySaved, true);
    } finally {
      await instance.close();
    }
  });
});

const insertion = (values: string) =>
  `insert into settings (id, provider, base_url, model, sealed_key, effort, cli_choice) values ${values}`;

describe("the Provider settings row holds the columns of its family and no empty text", () => {
  it("refuses an empty text, a missing key of a Provider that needs one, a CLI choice on a keyed Provider, a CLI row that contradicts its choice and a Grok Bot row that holds a column", async () => {
    const instance = await Instance.start();
    const refused = (values: string, check: RegExp) => {
      assert.throws(() => {
        instance.database.exec(insertion(values));
      }, check);
    };

    try {
      await instance.setUp();
      refused(
        "(1, 'openai-compatible', 'https://x.test/v1', 'm', '', null, null)",
        /settings_no_empty_text/u,
      );
      refused(
        "(1, 'openrouter', 'https://x.test/v1', 'm', null, null, null)",
        /settings_http_columns/u,
      );
      refused(
        "(1, 'openai', 'https://x.test/v1', 'm', 'sealed', null, 'custom')",
        /settings_http_columns/u,
      );
      refused("(1, 'codex', null, '', null, null, 'custom')", /settings_no_empty_text/u);
      refused("(1, 'codex', null, 'a-model', null, null, 'cli-defaults')", /settings_cli_columns/u);
      refused("(1, 'codex', null, null, null, null, 'custom')", /settings_cli_columns/u);
      refused("(1, 'claude-code', null, null, null, null, null)", /settings_cli_columns/u);
      refused("(1, 'grok-bot', null, 'a-model', null, null, null)", /settings_bot_columns/u);
      assert.equal(instance.database.rowCount("settings"), 0);
    } finally {
      await instance.close();
    }
  });
});
