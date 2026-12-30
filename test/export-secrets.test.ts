import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { createAgentToken } from "./agent-token.ts";
import { exportedZip, savedNote } from "./export-restore-fixtures.ts";
import { ORIGIN, SECRET_KEY, SETUP_CODE, preparedInstance } from "./instance.ts";
import type { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { SAVED_CREDENTIALS } from "./saved-credentials.ts";
import { entriesOf } from "./zip-fixtures.ts";

const NOTE = "Words of the owner that the Export must hold.";

const NOT_IN_USE = [
  "ai_tasks.callback_hash",
  "pending_owner_keys.key_digest",
  "pending_owner_keys.proof_digest",
  "spent_reset_codes.digest",
  "x_verifications.digest",
];

const SECRET_COLUMNS =
  "select tables.name as tableName, columns.name as columnName from sqlite_schema as tables, pragma_table_info(tables.name) as columns where tables.type = 'table' and (columns.name like 'sealed%' or columns.name like '%digest' or columns.name like '%hash') and columns.type = 'TEXT' order by 1, 2";

const ColumnSchema = z.object({ tableName: z.string(), columnName: z.string() });

const HeldSchema = z.object({ held: z.string() });

const storedSecrets = (instance: Instance) =>
  instance.database.rows(ColumnSchema, SECRET_COLUMNS).map(({ tableName, columnName }) => ({
    column: `${tableName}.${columnName}`,
    held: instance.database
      .rows(
        HeldSchema,
        `select ${columnName} as held from ${tableName} where ${columnName} is not null`,
      )
      .map(({ held }) => held),
  }));

it("a downloaded Export holds the Notes of the owner, and no secret or sign-in data of the Instance", async (t) => {
  let ownerKey = "";
  const instance = await preparedInstance(
    { secretKey: SECRET_KEY, publicOrigin: ORIGIN },
    async (started) => {
      ownerKey = await started.setUp();
    },
  );

  t.onTestFinished(() => instance.close());

  const item = await paste(instance, "kept", { title: "Kept" });
  const { value: agentToken } = await createAgentToken(instance, "Reader");

  await savedNote(instance, item, NOTE);

  for (const { path, settings } of SAVED_CREDENTIALS) {
    const { status, body } = await instance.send("PUT", path, settings);

    assert.equal(status, 200, body);
  }

  instance.database.exec(
    "insert into vault_settings (id, mode, repository, branch, sealed_token) values (1, 'github', 'owner/notes', 'main', 'synthetic-sealed-token')",
  );
  instance.database.exec(
    "insert into reddit_account (id, sealed_session, state, state_at, refused_threads) values (1, 'synthetic-sealed-session', 'connected', 1, '[]')",
  );
  instance.database.exec(
    "insert into settings (id, provider, base_url, model, sealed_key) values (1, 'openrouter', 'https://openrouter.ai/api/v1', 'free/model', 'synthetic-sealed-provider-key')",
  );
  instance.database.exec(
    "insert into openrouter_connect_transactions (state_digest, session_digest, sealed_verifier, model, expected_revision, public_origin, expires_at) select 'synthetic-state-digest', digest, 'synthetic-sealed-verifier', 'free/model', 1, ?, 1 from sessions limit 1",
    ORIGIN,
  );

  const stored = storedSecrets(instance);
  const secrets = [
    ["the owner key", ownerKey],
    ["the setup code", SETUP_CODE],
    ["the sealing key", SECRET_KEY],
    ["the session", instance.ownerCookie.slice(instance.ownerCookie.indexOf("=") + 1)],
    ["the agent token", agentToken],
    ...SAVED_CREDENTIALS.map(({ path, secret }) => [path, secret] as const),
    ...stored.flatMap(({ column, held }) => held.map((secret) => [column, secret] as const)),
  ] as const;
  const entries = await entriesOf(await exportedZip(instance));
  const holding = (text: string) =>
    [...entries].flatMap(([name, bytes]) =>
      name.includes(text) || Buffer.from(bytes).includes(text) ? [name] : [],
    );

  assert.deepEqual(
    stored.flatMap(({ column, held }) => (held.length === 0 ? [column] : [])),
    NOT_IN_USE,
  );
  assert.notDeepEqual(holding(NOTE), []);
  assert.deepEqual(
    secrets.flatMap(([what, secret]) => holding(secret).map((name) => `${what} in ${name}`)),
    [],
  );
});
