import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SEARCH_MAX } from "../src/core/contract/item-contract.ts";
import { topicPath } from "../src/core/contract/topic-path.ts";
import { isDocumentPath } from "../src/http/document-path.ts";
import {
  SETTING_IDS,
  arrivalAt,
  canonical,
  filtersAt,
  listAddress,
  noticeAt,
  pathOf,
  returnAddress,
  settingAt,
  settingPath,
  settled,
} from "../web/src/address.ts";
import { isOwnerOnlyPath, pageAt } from "../web/src/pages.ts";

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
  ["/today", "/today"],
  ["/today/?q=red", "/today"],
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
  for (const [arrives, becomes] of ROWS) {
    it("reads " + (arrives.length > 60 ? arrives.slice(0, 60) + "…" : arrives), () => {
      assert.equal(canonical(arrives), becomes);
      assert.equal(canonical(becomes), becomes, "a second time");
      assert.ok(isDocumentPath(pathOf(becomes)), "served as the page");
    });
  }
});

describe("the filters come from the address", () => {
  it("reads each filter the page keeps and nothing else", () => {
    assert.deepEqual(filtersAt("/highlights?q=red&source=x&topic=a&view=all"), {
      view: null,
      q: "red",
      source: "x",
      topic: "a",
      tag: null,
    });
  });

  it("keeps the Library behind an Item at the filters the reading started from", () => {
    assert.equal(listAddress({ address: "/?q=red&saved=3", back: null }), "/?q=red");
    assert.equal(listAddress({ address: "/items/3", back: "/?topic=a" }), "/?topic=a");
    assert.equal(listAddress({ address: "/items/3", back: "/highlights?topic=a" }), "/");
    assert.equal(listAddress({ address: "/items/3", back: null }), "/");
  });
});

describe("what waits on an entry is named apart from the page", () => {
  it("leaves the page when the share or the notice is settled", () => {
    assert.equal(settled("/?topic=a&saved=12"), "/?topic=a");
    assert.equal(settled("/?link=" + LINK), "/");
    assert.equal(settled("/settings?openrouter=connected"), "/settings/ai");
    assert.equal(settled("/settings/ai?openrouter=connected"), "/settings/ai");
  });

  it("reads the share only on the Library and the notice only on the AI setting", () => {
    assert.deepEqual(arrivalAt("/?topic=a&saved=12"), { kind: "saved", id: 12, refreshed: false });
    assert.equal(arrivalAt("/highlights?saved=12"), null);
    assert.equal(noticeAt("/settings?openrouter=incomplete"), "incomplete");
    assert.equal(noticeAt("/?openrouter=incomplete"), null);
  });

  it("names the setting, and none on the page of all settings", () => {
    assert.equal(settingAt("/settings#obsidian"), "obsidian");
    assert.equal(settingAt("/settings"), null);
    assert.equal(settingAt("/topics/ai"), null);
  });
});

describe("every setting has its own address", () => {
  for (const id of SETTING_IDS) {
    const address = settingPath(id);

    it("keeps " + address + " and opens it from its old hash, for the owner only", () => {
      assert.equal(canonical(address), address);
      assert.equal(canonical("/settings#" + id), address);
      assert.equal(settingAt(address), id);
      assert.deepEqual(pageAt(address), { name: "settings" });
      assert.ok(isOwnerOnlyPath(address));
      assert.ok(isDocumentPath(address));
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
