import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { RestoreStatusSchema } from "../src/core/contract/restore-contract.ts";
import type { RestoreRefusal } from "../src/core/contract/restore-contract.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { VARIANTS } from "./restore-check-variants.ts";
import { settledRestore, startedRestore, uploadedRestore } from "./restore-fixtures.ts";
import { entriesOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

describe("the check refuses a zip it cannot trust before it writes a record", () => {
  let source: Instance;
  let target: Instance;
  let entries: Entries;
  let zip: Uint8Array;

  beforeAll(async () => {
    source = await Instance.start();
    await source.setUp();
    await savedLibrary(source, { inlineText: 3, fileText: 0 });
    zip = await exportedZip(source);
    entries = await entriesOf(zip);
    target = await Instance.start();
    await target.setUp();
  });

  afterAll(async () => {
    await source.close();
    await target.close();
  });

  const expectRefused = async (id: number, code: RestoreRefusal) => {
    const failed = await settledRestore(target, ["failed"]);

    assert.deepEqual(RestoreStatusSchema.parse(failed), {
      state: "failed",
      libraryEmpty: true,
      onlyWaitingLinks: false,
      database: target.database.libraryName(),
      id,
      failure: code,
      holdsLibrary: false,
    });
    await until(
      `the parts of Restore ${String(id)} are deleted`,
      () => listedKeys(target.core.files, `restores/${String(id)}/`),
      (keys) => keys.length === 0,
    );
    assert.equal(await target.itemTotal(), 0);
  };

  VARIANTS.forEach(([code, name, variant]) => {
    it(`fails with ${code} for ${name}, deletes the parts and leaves the library empty`, async () => {
      const bytes = await variant(entries, zip);

      await expectRefused(await startedRestore(target, bytes), code);
    });
  });

  it("fails with incomplete-upload when a stored part is shorter than announced, deletes the parts and leaves the library empty", async () => {
    const id = await uploadedRestore(target, zip);

    const [key] = await listedKeys(target.core.files, `restores/${String(id)}/`);
    assert.ok(key !== undefined);
    await target.core.files.put(key, zip.subarray(0, zip.length - 100));
    assert.equal((await target.send("POST", `/api/restore/${String(id)}/start`)).status, 202);
    await expectRefused(id, "incomplete-upload");
  });
});
