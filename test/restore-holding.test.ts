import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { RestoreErrorSchema, RestoreStatusSchema } from "../src/core/contract/restore-contract.ts";
import { Instance } from "./instance.ts";
import { holdLibrary, settledRestore } from "./restore-fixtures.ts";
import { refusal } from "./restoring-fixtures.ts";

const xLink = (id: number): string => `https://x.com/someone/status/${String(id)}`;

describe("a Restore that failed with other-release holds the library once it tallied a record, until the owner cancels it", () => {
  let instance: Instance;
  const link = { url: xLink(3_600_000_020) };

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterEach(() => instance.close());

  it("refuses a Paste and a second upload into a library that looks empty, and takes the Paste after Cancel", async () => {
    holdLibrary(instance, "failed", "other-release", "tables", true);

    const askedAt = Date.now();

    instance.database.exec("update log_start set started_at = 1000");

    const held = await instance.read("GET", "/api/restore", RestoreStatusSchema);

    assert.deepEqual(held.state === "failed" && [held.libraryEmpty, held.holdsLibrary], [
      true,
      true,
    ]);

    const upload = await instance.send("POST", "/api/restore", { bytes: 1, parts: 1 });

    assert.equal(upload.status, 409);
    assert.equal(RestoreErrorSchema.parse(JSON.parse(upload.body)).code, "restore-open");

    const refused = await instance.send("POST", "/api/items", link);

    assert.equal(refused.status, 503);
    assert.equal(refusal(refused).body.code, "restoring");

    assert.equal((await instance.send("DELETE", "/api/restore/1")).status, 202);
    await settledRestore(instance, ["cancelled"]);
    assert.equal(
      instance.database.rowCount("log_start", "started_at >= ?", askedAt),
      1,
      "the Log of the emptied library no longer starts when the restored one did",
    );

    assert.equal((await instance.send("POST", "/api/items", link)).status, 201);
  });
});
