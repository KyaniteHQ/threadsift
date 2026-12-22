import assert from "node:assert/strict";
import { it } from "node:test";

import { restoreDirectoryLimits } from "../src/core/contract/restore-contract.ts";
import { startRestore } from "../src/features/restore/core/restore-start.ts";
import { putPart, restoreStatus } from "./restore-fixtures.ts";
import { fresh, versionedUpload } from "./restore-generation-fixtures.ts";
import { zipOfFiles } from "./zip-fixtures.ts";

it("does not fail a replacement selected during a count over the Worker entry limit", async (t) => {
  const empty = new Uint8Array(0);
  const zip = zipOfFiles(
    Array.from({ length: restoreDirectoryLimits("cloudflare").entries + 1 }, (_, at) => ({
      name: "threadsift-export/items/" + String(at) + "/post-1-1.md",
      bytes: empty,
    })),
  );
  const target = await fresh(t);
  const id = await versionedUpload(target, zip);
  const { core } = target;
  const worker = { ...core, config: { ...core.config, installTarget: "cloudflare" as const } };
  const get = core.files.get.bind(core.files);
  const reading = t.mock.method(core.files, "get", async (...args: Parameters<typeof get>) => {
    reading.mock.restore();
    const body = await get(...args);
    assert.equal((await putPart(target, id, zip)).status, 204);
    return body;
  });
  assert.deepEqual(await startRestore(worker, id), { kind: "incomplete-upload" });
  assert.equal((await restoreStatus(target)).state, "uploading");
  assert.deepEqual(await startRestore(worker, id), { kind: "too-many-entries" });
  assert.equal((await restoreStatus(target)).state, "failed");
});
