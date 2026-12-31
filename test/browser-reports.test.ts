import assert from "node:assert/strict";

import { it, vi } from "vitest";
import { z } from "zod";

import { Instance } from "./instance.ts";

const CALLED = { type: "csp-violation", url: "https://threadsift.example/items/7?token=secret" };

it("logs what a browser reports without a query, a foreign address or a sample of the page, and drops what an extension caused", async () => {
  const instance = await Instance.start();
  await instance.setUp();
  const logged = vi.spyOn(console, "warn").mockReturnValue();

  const answer = await instance.send(
    "POST",
    "/api/browser-reports",
    [
      {
        ...CALLED,
        body: {
          effectiveDirective: "img-src",
          blockedURL: "https://private.example/a.png?key=secret",
          sourceFile: "https://threadsift.example/assets/app.js?v=secret",
          lineNumber: 3,
          sample: "secret",
        },
      },
      { ...CALLED, body: { sourceFile: "chrome-extension" } },
      { ...CALLED, body: { blockedURL: null, sourceFile: "moz-extension://abc/inject.js" } },
      { type: "crash", url: CALLED.url, body: null },
    ],
    { "content-type": "application/reports+json" },
  );
  const lines = logged.mock.calls.map(([line]) => z.json().parse(JSON.parse(String(line))));

  logged.mockRestore();
  await instance.close();
  assert.equal(answer.status, 204);
  assert.deepEqual(lines, [
    {
      event: "browser-report",
      type: "csp-violation",
      about: "img-src",
      blocked: "(address)",
      page: "/items/7",
      source: "/assets/app.js",
      line: 3,
    },
    {
      event: "browser-report",
      type: "crash",
      about: "",
      blocked: "",
      page: "/items/7",
      source: "",
      line: null,
    },
  ]);
});
