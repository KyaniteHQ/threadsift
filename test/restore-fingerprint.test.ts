import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { TestContext } from "node:test";

import { RestoreStatusSchema } from "../src/core/contract/restore-contract.ts";
import { fetchRestoreStatus } from "../web/src/restore-api.ts";
import {
  knowsFingerprint,
  matchFingerprint,
  rememberFingerprint,
} from "../web/src/restore-fingerprint.ts";
import { RESTORE_TEXT } from "../web/src/restore-text.ts";
import { uploadKnown, uploadZip } from "../web/src/restore-upload.ts";
import { refused } from "./browser-storage.ts";
import { instanceBehind } from "./hook-page.ts";
import type { Instance } from "./instance.ts";
import { LIBRARY, withFreshStorage } from "./note-storage.ts";

const BYTES = 64;

const zipNamed = (name: string, lastModified = 1) =>
  new File([new Uint8Array(BYTES)], name, { lastModified });

async function uploading(t: TestContext) {
  const instance = await instanceBehind(t);
  const created = await instance.send("POST", "/api/restore", { bytes: BYTES, parts: 1 });

  assert.equal(created.status, 201);

  const view = await fetchRestoreStatus(new AbortController().signal);

  assert.equal(view.state, "uploading");

  return { instance, view };
}

const steps = () => ({
  progress: mock.fn(),
  refresh: () => Promise.resolve({ kind: "failed" } as const),
  follow: mock.fn(),
  reconcile: mock.fn(),
});

const statusOf = async (instance: Instance) =>
  RestoreStatusSchema.parse(JSON.parse((await instance.send("GET", "/api/restore")).body));

const received = async (instance: Instance) => {
  const view = await statusOf(instance);

  return view.state === "uploading" ? view.received : null;
};

describe("an interrupted Restore upload", () => {
  withFreshStorage();

  it("does not know a file when this browser kept no fingerprint, so it starts nothing", async (t) => {
    const { instance, view } = await uploading(t);
    const run = steps();

    assert.equal(uploadKnown(view), false);

    const outcome = await uploadZip(view.database, zipNamed("library.zip"), view, run);

    assert.deepEqual(outcome, { kind: "error", text: RESTORE_TEXT.unknownFile });
    assert.equal(run.follow.mock.callCount(), 0);
    assert.deepEqual(await received(instance), []);
  });

  it("refuses another file of the same size", async (t) => {
    const { instance, view } = await uploading(t);
    const run = steps();

    rememberFingerprint(view.database, view.id, zipNamed("library.zip"));
    assert.equal(uploadKnown(view), true);

    const outcome = await uploadZip(view.database, zipNamed("other.zip"), view, run);

    assert.deepEqual(outcome, { kind: "error", text: RESTORE_TEXT.wrongFile });
    assert.equal(run.follow.mock.callCount(), 0);
    assert.deepEqual(await received(instance), []);
  });

  it("resumes with the file that started it", async (t) => {
    const { instance, view } = await uploading(t);
    const run = steps();

    rememberFingerprint(view.database, view.id, zipNamed("library.zip"));
    await uploadZip(view.database, zipNamed("library.zip"), view, run);
    assert.equal(run.follow.mock.callCount(), 1);
    assert.notEqual((await statusOf(instance)).state, "uploading");
  });
});

describe("the fingerprint of a Restore upload", () => {
  withFreshStorage();

  it("is unknown for an upload this browser did not start", () => {
    assert.equal(knowsFingerprint(LIBRARY, 3), false);
    assert.equal(matchFingerprint(LIBRARY, 3, zipNamed("a.zip")), "unknown");
  });

  it("tells the same file, another name, size or time of change apart", () => {
    rememberFingerprint(LIBRARY, 3, zipNamed("a.zip"));
    assert.equal(matchFingerprint(LIBRARY, 3, zipNamed("a.zip")), "match");
    assert.equal(matchFingerprint(LIBRARY, 3, zipNamed("b.zip")), "other");
    assert.equal(matchFingerprint(LIBRARY, 3, zipNamed("a.zip", 2)), "other");
    assert.equal(matchFingerprint(LIBRARY, 4, zipNamed("a.zip")), "unknown");
    assert.equal(matchFingerprint("another", 3, zipNamed("a.zip")), "unknown");
  });

  it("stays known in this page when the browser refuses to store it", () => {
    refused.add("setItem");
    rememberFingerprint(LIBRARY, 5, zipNamed("a.zip"));
    assert.equal(knowsFingerprint(LIBRARY, 5), true);
    assert.equal(matchFingerprint(LIBRARY, 5, zipNamed("a.zip")), "match");
  });
});
