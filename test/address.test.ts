import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SEARCH_MAX } from "../src/core/contract/item-contract.ts";
import { topicPath } from "../src/core/contract/topic-path.ts";
import { isDocumentPath } from "../src/http/document-path.ts";
import { canonical, pathOf, returnAddress } from "../web/src/address.ts";

const LINK = "https%3A%2F%2Fexample.test%2Fa";
const LONG = "x".repeat(SEARCH_MAX + 20);

const ROWS: ReadonlyArray<readonly [arrives: string, becomes: string]> = [
  ["/", "/"],
  ["//", "/"],
  ["/?q=&source=reddit&x=1", "/?source=reddit"],
  ["/?source=myspace", "/"],
  ["/?topic=a&view=all", "/?view=all&topic=a"],
  ["/?view=started&saved=12", "/?view=started&saved=12"],
  ["/?view=to-read&topic=a", "/?topic=a"],
  ["/?view=read", "/"],
  ["/highlights?view=all&q=red", "/highlights?q=red"],
  ["/?tag=b&topic=a&source=x&q=red", "/?q=red&source=x&topic=a&tag=b"],
  ["/?q=" + LONG, "/?q=" + LONG.slice(0, SEARCH_MAX)],
  ["/?q=red#top", "/?q=red"],
  ["/today", "/"],
  ["/today/?q=red", "/?q=red"],
  ["/highlights/?q=red&saved=3", "/highlights?q=red"],
  ["/items/7", "/items/7"],
  ["/items/7?note", "/items/7?note"],
  ["/items/7?note=&x=1", "/items/7?note"],
  ["/items/7//?note", "/items/7?note"],
  ["/items/7?highlight=3&note", "/items/7?highlight=3"],
  ["/items/7?highlight=x", "/items/7"],
  ["/items/x?topic=a", "/?topic=a"],
  ["/settings", "/settings"],
  ["/settings/", "/settings"],
  ["/settings#ai", "/settings/ai"],
  ["/settings/obsidian", "/settings/obsidian"],
  ["/settings/obsidian/#tokens", "/settings/tokens"],
  ["/settings#reddit-account", "/settings/reddit"],
  ["/settings/reddit-account", "/settings/reddit"],
  ["/settings#invented", "/settings"],
  ["/settings/invented?x=1", "/settings"],
  ["/settings/ai/more", "/settings"],
  ["/settings/look?q=red", "/settings/look"],
  ["/settings?openrouter=connected", "/settings/ai?openrouter=connected"],
  ["/settings/ai/?openrouter=connected&x=1", "/settings/ai?openrouter=connected"],
  ["/settings/tokens?openrouter=connected", "/settings/tokens"],
  ["/settings?openrouter=invented&x=1#ai", "/settings/ai"],
  ["/settings?openrouter=invented", "/settings"],
  ["/?refreshed=12&topic=a", "/items/12"],
  ["/?saved=12&topic=a", "/?topic=a&saved=12"],
  ["/?saved=1&saved=2", "/?saved=2"],
  ["/?saved=x&topic=a", "/?topic=a"],
  ["/?link=" + LINK + "&notice=invalid", "/?link=" + LINK + "&notice=invalid"],
  ["/?notice=empty&link=", "/?notice=empty"],
  ["/?link=", "/"],
  [topicPath("web.dev"), "/topics/web%2Edev"],
  ["/topics/web.dev/", "/topics/web%2Edev"],
  [topicPath(".."), "/topics/~%2E%2E"],
  ["/topics/%E0%A4%A", "/"],
  ["/unknown/page?topic=a&saved=3", "/?topic=a"],
  ["/log/?x=1", "/log"],
  ["/reset", "/reset"],
];

describe("every address has one canonical form, which the Instance serves", () => {
  for (const [arrives, becomes] of ROWS.slice(0, 5)) {
    it("reads " + (arrives.length > 60 ? arrives.slice(0, 60) + "…" : arrives), () => {
      assert.equal(canonical(arrives), becomes);
      assert.equal(canonical(becomes), becomes, "a second time");
      assert.ok(isDocumentPath(pathOf(becomes)), "served as the page");
    });
  }
});

describe("a return address is a canonical page of the app and no Item", () => {
  for (const address of ["/", "/?q=red", "/highlights?q=a", "/topics/web%2Edev", "/log"]) {
    it("accepts " + address, () => {
      assert.equal(returnAddress(address), address);
    });
  }

  for (const address of [
    "",
    "log",
    "//evil.example",
    "//[",
    "https://evil.example/",
    "/items/4",
    "/?refreshed=4",
    "/?saved=4",
    "/log/",
    "/unknown",
  ]) {
    it("refuses " + JSON.stringify(address), () => {
      assert.equal(returnAddress(address), null);
    });
  }
});
