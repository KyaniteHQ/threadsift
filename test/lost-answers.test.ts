import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";

import { ExportStatusSchema } from "../src/core/contract/export-contract.ts";
import type { ExportStatus } from "../src/core/contract/export-contract.ts";
import { X_API_TEXT } from "../web/src/base/x-api-text.ts";
import { uploadZip } from "../web/src/settings/restore-upload.ts";
import { START, reduceRevoke } from "../web/src/settings/token-revoke.ts";
import type { RevokeFlow } from "../web/src/settings/token-revoke.ts";
import { useBackup } from "../web/src/settings/use-backup.ts";
import { useXActions } from "../web/src/settings/x-api-form.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { answering, drawnHook, losingAnswersOf } from "./hook-page.ts";
import { Instance } from "./instance.ts";
import { until as exported } from "./library-fixtures.ts";
import { DATABASE, reactPage } from "./react-page.ts";
import { restoreStatus } from "./restore-fixtures.ts";
import { until } from "./until.ts";

const { useState } = await import("react");

const NONE: ExportStatus = { state: "none" };

const ignored = () => {};

function useExport(first: ExportStatus) {
  const [view, changed] = useState(first);

  return {
    view,
    ...useBackup(view, changed, () => Promise.resolve({ kind: "superseded" as const })),
  };
}

describe("a write whose answer was lost", () => {
  const page = reactPage();

  it("shows the Export that started, and then that it was deleted", async (t) => {
    const { instance } = await losingAnswersOf(t, ["/api/export"]);
    const { form, close } = await drawnHook(page, () => useExport(NONE));
    onTestFinished(close);

    form().start();
    await until(() => form().busy === null && form().view.state !== "none");
    assert.equal(form().result, null);
    await exported(
      "the Export is ready",
      () => instance.read("GET", "/api/export", ExportStatusSchema),
      ({ state }) => state === "ready",
    );
    form().remove();
    await until(() => form().busy === null && form().view.state === "none");
    assert.equal(form().result, null);
  });

  it("does not claim that an Export did not start when its status cannot be read either", async (t) => {
    answering(t, () => {
      throw new TypeError("no answer");
    });

    const { form, close } = await drawnHook(page, () => useExport(NONE));
    onTestFinished(close);

    form().start();
    await until(() => form().result !== null);
    assert.match(form().result?.text ?? "", /^Couldn’t confirm whether/u);
  });

  it("follows the Restore that started", async (t) => {
    const source = await Instance.start();
    let bytes: Blob;

    try {
      await source.setUp();
      bytes = new Blob([Uint8Array.from(await exportedZip(source))]);
    } finally {
      await source.close();
    }

    const { instance } = await losingAnswersOf(t, ["/api/restore/1/start"]);
    const file = {
      name: "library.zip",
      size: bytes.size,
      lastModified: 1,
      slice: bytes.slice.bind(bytes),
    };
    const reconcile = vi.fn<(id: number) => void>();
    const outcome = await uploadZip(DATABASE.name, file, await restoreStatus(instance), {
      progress: ignored,
      refresh: async () => ({ kind: "read", view: await restoreStatus(instance) }),
      follow: ignored,
      reconcile,
    });

    assert.equal(outcome, null);
    assert.deepEqual(reconcile.mock.calls, [[1]]);
  });

  it("reads the X settings again and does not claim that no check started", async () => {
    const refresh = vi.fn<() => void>();
    const { form, close } = await drawnHook(page, () => useXActions(ignored, refresh));
    onTestFinished(close);

    void form().run("check", () => Promise.reject(new TypeError("no answer")));
    await until(() => form().flow.kind === "done");
    assert.deepEqual(form().flow, {
      kind: "done",
      action: "check",
      outcome: { kind: "error", text: X_API_TEXT.checkUnconfirmed },
    });
    assert.equal(refresh.mock.calls.length, 1);
  });

  it("still tells of a token revoke that failed after Cancel or another row was pressed", () => {
    const revoking = [
      { kind: "ask", id: 1 },
      { kind: "begin", id: 1, request: 1 },
      { kind: "cancel", id: 1 },
      { kind: "ask", id: 2 },
      { kind: "refuse", id: 1, request: 1 },
    ] as const;

    assert.deepEqual(
      revoking.reduce<RevokeFlow>((flow, event) => reduceRevoke(flow, event), START),
      { kind: "failed", id: 1 },
    );
  });
});
