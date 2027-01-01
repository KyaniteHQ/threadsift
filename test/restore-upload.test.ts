import assert from "node:assert/strict";

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import { RESTORE_PART_BYTES } from "../src/core/contract/limits.ts";
import {
  RestoreErrorSchema,
  StartedRestoreSchema,
  partsOf,
} from "../src/core/contract/restore-contract.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { rememberFingerprint } from "../web/src/settings/restore-fingerprint.ts";
import { RESTORE_TEXT } from "../web/src/settings/restore-text.ts";
import { uploadZip } from "../web/src/settings/restore-upload.ts";
import type { Progress } from "../web/src/settings/restore-upload.ts";
import { atClock } from "./clock-fixtures.ts";
import { exportedZip, readyExport, savedLibrary } from "./export-restore-fixtures.ts";
import { imagesOf, storeImages } from "./file-store-fixtures.ts";
import { answering } from "./hook-page.ts";
import { Instance } from "./instance.ts";
import { deleteItem, paste } from "./library-fixtures.ts";
import { putPart, restoredDone, restoreStatus, startedOnCloudflare } from "./restore-fixtures.ts";
import { fresh } from "./restore-generation-fixtures.ts";

const NamedSchema = z.object({ id: z.number(), name: z.string() });

const codeOf = (body: string) => RestoreErrorSchema.parse(JSON.parse(body)).code;

const emptied = async (t: TestContext) => {
  const into = await fresh(t);
  const id = await paste(into, "gone", { title: "Gone", topic: "Old", tags: ["stale"] });

  into.database.exec("insert into imports (name, cursor, updated_at) values ('x', 'c', 1)");
  into.database.exec("insert into bookmark_window (id, pages, updated_at) values (1, 1, 1)");
  await deleteItem(into, id);

  return into;
};

const leftovers = ({ database }: Instance) =>
  ["topics", "tags", "imports", "bookmark_window"].map((table) => database.rowCount(table));

const names = ({ database }: Instance) =>
  ["topics", "tags"].map((table) =>
    database.rows(NamedSchema, `select id, name from ${table} order by id`),
  );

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

  const uploaded = async (into: Instance) => {
    const { id } = await into.read("POST", "/api/restore", StartedRestoreSchema, {
      bytes: zip.length,
      parts: 1,
    });

    assert.equal((await putPart(into, id, zip)).status, 204);

    return id;
  };

  it("restores into a library whose last Item was deleted, and clears what that Item left", async (t) => {
    const into = await emptied(t);

    assert.deepEqual(leftovers(into), [1, 1, 1, 1]);
    assert.equal((await restoreStatus(into)).libraryEmpty, true);

    const id = await uploaded(into);

    assert.equal((await into.send("POST", `/api/restore/${String(id)}/start`)).status, 202);
    await restoredDone(into);

    assert.deepEqual(names(into), names(source));
    assert.equal(into.database.rowCount("items"), source.database.rowCount("items"));
  });

  it("refuses a library that holds only a Waiting link, and clears nothing", async (t) => {
    const into = await emptied(t);

    into.database.exec(
      "insert into waiting_links (normalized_url, typed_url, state, day_started_at, last_tried_at) values ('https://w.test/', 'https://w.test/', 'no-host', 1, 1)",
    );
    const refused = await into.send("POST", "/api/restore", { bytes: zip.length, parts: 1 });

    assert.deepEqual([refused.status, codeOf(refused.body)], [409, "library-not-empty"]);
    assert.equal((await restoreStatus(into)).onlyWaitingLinks, true);
    assert.deepEqual(leftovers(into), [1, 1, 1, 1]);
  });

  it("starts nothing and clears nothing when an Item arrives between the check and the start", async (t) => {
    const into = await emptied(t);
    const id = await uploaded(into);
    const { files } = into.core;
    const list = files.list.bind(files);
    let arrived = false;

    vi.spyOn(files, "list").mockImplementation(async (...asked) => {
      if (!arrived) {
        arrived = true;
        await paste(into, "late", { title: "Late", topic: "Fresh", tags: ["new"] });
      }

      return list(...asked);
    });
    const refused = await into.send("POST", `/api/restore/${String(id)}/start`);

    assert.deepEqual([refused.status, codeOf(refused.body)], [409, "library-not-empty"]);
    assert.equal(arrived, true);
    assert.equal((await restoreStatus(into)).state, "uploading");
    assert.deepEqual(leftovers(into), [2, 2, 1, 1]);
    assert.equal(into.database.rowCount("items"), 1);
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

  it("names the proxy that refuses a part as too large, and restores the same zip once the proxy allows it", async (t) => {
    const into = await fresh(t);
    const file = new File([zip.slice()], "export.zip");
    const proxyAllowing = (maxSize: number) => (path: string, init: RequestInit) =>
      new Hono()
        .use(bodyLimit({ maxSize }))
        .all("*", () => into.request(path, init))
        .request(path, init);
    const behind = answering(t, proxyAllowing(zip.length - 1));
    const upload = async () => {
      const view = await restoreStatus(into);

      return uploadZip(view.database, file, view, {
        progress: () => {},
        refresh: async () => ({ kind: "read", view: await restoreStatus(into) }),
        follow: () => {},
        reconcile: () => {},
      });
    };

    assert.deepEqual(await upload(), { kind: "error", text: RESTORE_TEXT.proxyLimit });
    assert.match(RESTORE_TEXT.proxyLimit, /proxy .* 32 MiB/u);

    const stopped = await restoreStatus(into);

    assert.ok(stopped.state === "uploading", `the Restore is uploading, not ${stopped.state}`);
    behind(proxyAllowing(RESTORE_PART_BYTES));

    assert.equal(await upload(), null);
    assert.equal((await restoredDone(into)).id, stopped.id);
    assert.equal(into.database.rowCount("items"), source.database.rowCount("items"));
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
