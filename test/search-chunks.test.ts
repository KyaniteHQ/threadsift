import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { searchText } from "../src/core/contract/search-terms.ts";
import { partChunks } from "../src/features/item/core/search-chunks.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

const WORDS = {
  plain: "reading ",
  "with combining marks": "cafe\u0301s ",
  "with hidden points": "co\u00ADoperate ",
  "outside the basic plane": "\u{10400}\u{10401}\u{10402} ",
  "behind a hidden point": "\u200Bzero, ",
  "written without spaces": "地下鉄",
};

const FIRST_HANGUL = 0xac_00;

const HANGUL = 11_000;

describe("a long text is cut for the search index between words", () => {
  it.each(Object.entries(WORDS))("%s", (_name, word) => {
    for (let shift = 0; shift < word.length; shift += 1) {
      const body = ".".repeat(shift) + word.repeat(Math.ceil(600_000 / word.length));
      const chunks = partChunks("post-text", body);

      assert.ok(chunks.length > 1);
      assert.equal(chunks.join(""), body);
      assert.ok(chunks.map((chunk) => searchText(chunk)).join(" ") === searchText(body));
    }
  });

  it("and a word that is longer than a cut keeps its start", () => {
    const word = Array.from({ length: 300_000 }, (_, at) =>
      String.fromCodePoint(FIRST_HANGUL + (at % HANGUL)),
    ).join("");
    const [start = "", ...rest] = partChunks("post-text", `${word} end`);

    assert.equal(start.length, 125_000);
    assert.ok(word.startsWith(start));
    assert.deepEqual(rest, [" end"]);
  });
});

it("a search part is refused without its folded text, which is what a search reads", async () => {
  using stored = instanceDatabase();
  const database = databaseOf(stored.file);
  const item = await storedItem(stored.db);
  const written = (folded: string | null) => () => {
    database.exec(
      "insert into search_parts (item_id, kind, body, folded) values (?, 'title', 'Quartz', ?)",
      item,
      folded,
    );
  };

  assert.throws(written(null), /NOT NULL constraint failed: search_parts\.folded/u);
  written("quartz")();
  assert.throws(() => {
    database.exec("update search_parts set folded = 'other' where item_id = ?", item);
  }, /a body and its folded text never change/u);
  assert.equal(
    database.count("select count(*) as n from search_words where search_words match 'quartz'"),
    1,
  );
});
