import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { RESTORE_PART_BYTES } from "../src/core/contract/limits.ts";
import {
  RestoreErrorSchema,
  StartedRestoreSchema,
  partsOf,
} from "../src/core/contract/restore-contract.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { rememberFingerprint } from "../web/src/settings/restore-fingerprint.ts";
import { uploadZip } from "../web/src/settings/restore-upload.ts";
import type { Progress } from "../web/src/settings/restore-upload.ts";
import { atClock } from "./clock-fixtures.ts";
import { exportedZip, readyExport, savedLibrary } from "./export-restore-fixtures.ts";
import { imagesOf, storeImages } from "./file-store-fixtures.ts";
import { answering } from "./hook-page.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { putPart, restoredDone, restoreStatus, startedOnCloudflare } from "./restore-fixtures.ts";
import { fresh } from "./restore-generation-fixtures.ts";

const codeOf = (body: string) => RestoreErrorSchema.parse(JSON.parse(body)).code;

describe("an upload that is not whole or not allowed is refused before the check", () => {
  let source: Instance;
  let target: Instance;
  let zip: Uint8Array;

  beforeAll(async () => {
    source = await Instance.start();
    await source.setUp();
    await savedLibrary(source, { inlineText: 2, fileText: 0 });
    zip = await exportedZip(source);
    target = await Instance.start();
    await target.setUp();
  });

  afterAll(async () => {
    await source.close();
    await target.close();
  });

  it("answers 409 library-not-empty for an Instance that holds only an Item without a Digest", async (t) => {
    const held = await fresh(t);
    const item = { url: "https://held.test/a", page: { title: "Held", markdown: "Held." } };
    assert.equal((await held.send("POST", "/api/v1/items", item)).status, 201);
    const refused = await held.send("POST", "/api/restore", { bytes: zip.length, parts: 1 });

    assert.equal(refused.status, 409);
    assert.equal(codeOf(refused.body), "library-not-empty");
  });

  const created = async () => {
    const answer = await target.send("POST", "/api/restore", { bytes: zip.length, parts: 1 });

    assert.equal(answer.status, 201);

    return StartedRestoreSchema.parse(JSON.parse(answer.body)).id;
  };

  it("takes a part of the full part size, and refuses one byte more", async () => {
    const hourAgo = Date.now() - HOUR_MS;
    const { id, partBytes } = await atClock(
      () => hourAgo,
      () =>
        target.read("POST", "/api/restore", StartedRestoreSchema, {
          bytes: RESTORE_PART_BYTES + 1,
          parts: 2,
        }),
    );

    assert.equal(partBytes, RESTORE_PART_BYTES);
    assert.equal((await putPart(target, id, new Uint8Array(partBytes + 1))).status, 413);
    assert.equal((await putPart(target, id, new Uint8Array(partBytes))).status, 204);
    assert.equal(
      target.database.rowCount("restores", "id = ? and updated_at > created_at", id),
      1,
      "the day after which an upload is given up starts again with each part",
    );
    await cancelled(id);
  });

  const cancelled = async (id: number) => {
    assert.equal((await target.send("DELETE", `/api/restore/${String(id)}`)).status, 204);
  };

  const receivedParts = async () => {
    const status = await restoreStatus(target);

    assert.ok(status.state === "uploading", `the Restore is uploading, not ${status.state}`);

    return status.received;
  };

  it("refuses a start while a part is missing with 400 incomplete-upload, and on Cloudflare a zip above its entry limit with too-many-entries before the start batch ends a running Export", async () => {
    const id = await created();
    const started = await target.send("POST", `/api/restore/${String(id)}/start`);

    assert.equal(started.status, 400);
    assert.equal(codeOf(started.body), "incomplete-upload");
    await cancelled(id);

    const { id: exportId } = await readyExport(target);
    const { database } = await restoreStatus(target);

    target.database.exec(
      "update exports set state = 'running', finished_at = null where id = ?",
      exportId,
    );
    const large = await startedOnCloudflare(target);

    assert.deepEqual(
      [large.started, target.database.rowCount("exports", "state = 'running'")],
      [{ kind: "too-many-entries" }, 1],
    );
    assert.deepEqual(await restoreStatus(target), {
      state: "failed",
      libraryEmpty: true,
      onlyWaitingLinks: false,
      id: large.id,
      database,
      failure: "too-many-entries",
      holdsLibrary: false,
    });
    assert.equal(target.database.rowCount("jobs", "kind = 'restore'"), 0);
    assert.deepEqual(await listedKeys(target.core.files, `restores/${String(large.id)}/`), []);
    await cancelled(large.id);
  });

  it("accepts the same part twice, resumes the upload with the bytes of the parts it lacks and starts once", async (t) => {
    const itemId = await paste(source, "pictures", { title: "Pictures", noDigest: true });
    const staged = imagesOf(itemId, 96, 17, 2 * 1024 * 1024);

    await storeImages(source, staged);

    const large = await exportedZip(source);

    assert.equal(partsOf(large.length), 2);

    const { id } = await target.read("POST", "/api/restore", StartedRestoreSchema, {
      bytes: large.length,
      parts: 2,
    });
    const view = await restoreStatus(target);
    const first = large.subarray(0, RESTORE_PART_BYTES);

    assert.equal((await putPart(target, id, first)).status, 204);
    assert.equal((await putPart(target, id, first)).status, 204);

    assert.deepEqual(await receivedParts(), [1]);

    const file = new File([large.slice()], "export.zip");

    answering(t, (path, init) => target.request(path, init));
    rememberFingerprint(view.database, id, file);

    const shown: Array<Progress> = [];
    const refused = await uploadZip(view.database, file, await restoreStatus(target), {
      progress: (progress) => {
        shown.push(progress);
      },
      refresh: async () => ({ kind: "read", view: await restoreStatus(target) }),
      follow: () => {},
      reconcile: () => {},
    });

    assert.equal(refused, null);
    assert.deepEqual(shown, [
      ...[1, 2].map((sent) => ({ kind: "sending", sent, parts: 2 })),
      { kind: "checking" },
    ]);
    assert.equal((await target.send("POST", `/api/restore/${String(id)}/start`)).status, 409);
    assert.equal((await restoredDone(target)).missingFiles, 0);

    for (const { key, bytes } of staged.images) {
      const answer = await target.request(`/api/files/${key}`);

      assert.deepEqual(new Uint8Array(await answer.arrayBuffer()), bytes);
    }
  });
});
