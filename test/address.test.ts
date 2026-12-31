import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { isDocumentPath } from "../src/http/document-path.ts";
import { canonical, pathOf, returnAddress } from "../web/src/base/address.ts";

const ROWS: ReadonlyArray<readonly [arrives: string, becomes: string]> = [
  ["/", "/"],
  ["//", "/"],
  ["/?q=&topic=reddit&x=1", "/?topic=reddit"],
  ["/?view=all&source=reddit", "/"],
  ["/?topic=a&q=b", "/?q=b&topic=a"],
  ["/highlights?q=a", "/highlights"],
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
  for (const address of ["/", "/?q=red", "/highlights", "/settings/ai"]) {
    it("accepts " + address, () => {
      assert.equal(returnAddress(address), address);
    });
  }

  for (const address of [
    "",
    "highlights",
    "//evil.example",
    "//[",
    "https://evil.example/",
    "/items/4",
    "/?refreshed=4",
    "/?saved=4",
    "/highlights/",
    "/bot-setup",
    "/topics",
    "/topics/web%2Edev",
    "/unknown",
  ]) {
    it("refuses " + JSON.stringify(address), () => {
      assert.equal(returnAddress(address), null);
    });
  }
});
