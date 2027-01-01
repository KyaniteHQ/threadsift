import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { isDocumentPath } from "../src/http/document-path.ts";
import { canonical, pathOf, returnAddress } from "../web/src/base/address.ts";

const ROWS: ReadonlyArray<readonly [arrives: string, becomes: string]> = [
  ["/", "/"],
  ["//", "/"],
  ["/?q=&source=reddit&x=1", "/?source=reddit"],
  ["/?source=myspace", "/"],
  ["/?view=all", "/"],
  ["/?topic=a&view=all", "/?topic=a"],
  ["/?topic=a&view=to-read", "/?view=to-read&topic=a"],
];

describe("every address has one canonical form, which the Instance serves", () => {
  for (const [arrives, becomes] of ROWS) {
    it("reads " + arrives, () => {
      assert.equal(canonical(arrives), becomes);
      assert.equal(canonical(becomes), becomes, "a second time");
      assert.ok(isDocumentPath(pathOf(becomes)), "served as the page");
    });
  }
});

describe("a return address is a canonical page of the app and no Item", () => {
  for (const address of ["/", "/?q=red", "/highlights?q=a", "/bot-setup"]) {
    it("accepts " + address, () => {
      assert.equal(returnAddress(address), address);
    });
  }

  for (const address of [
    "",
    "bot-setup",
    "//evil.example",
    "//[",
    "https://evil.example/",
    "/items/4",
    "/?refreshed=4",
    "/?saved=4",
    "/bot-setup/",
    "/unknown",
  ]) {
    it("refuses " + JSON.stringify(address), () => {
      assert.equal(returnAddress(address), null);
    });
  }
});
