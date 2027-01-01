import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { searchText } from "../src/core/contract/search-terms.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { partChunks } from "../src/features/item/core/search-chunks.ts";
import { shownBodies } from "../src/features/item/core/search-shown.ts";
import { ARTICLE, container, published, storedItem } from "./reading-fixtures.ts";

const wordsIn = (text: string) => new Set(searchText(text).split(" "));

const shownWords = (text: string) =>
  wordsIn(shownBodies("article", text, partChunks("post-text", text)).join(" "));

type Case = readonly [name: string, markdown: string, shown: string, hidden: string];

const ticked = (text: string) => text.replaceAll("@", "\u0060");

const CASES: ReadonlyArray<Case> = [
  ["a link", "see [plan](https://a/b_(one)/zebra 'ti') now", "see plan now", "https zebra one ti"],
  ["a link with a relative address", "[plan](docs/zebra.md)", "plan", "docs zebra md"],
  ["a picture", "![a garden](/api/files/items/1/img-4-0-0.png)", "a garden", "api img png"],
  ["a picture in a link", "[![alt](img.png)](https://a/zebra)", "alt", "img png zebra"],
  [
    "a reference",
    "[ref][SECRET]\n\n[secret]:\n  https://x/zebra\n  'tit'\n\nend",
    "ref end",
    "secret zebra tit",
  ],
  [
    "quoted references",
    "> [foo]: https://e\n> [bar]: https://zebra\n> [text][bar]",
    "text",
    "foo bar zebra",
  ],
  ["a footnote", "word[^note]\n\n[^note]: its text", "word its text", "note"],
  [
    "a visible address",
    "<https://vis.ible/x> https://bare.example/q",
    "https vis ible bare example q",
    "",
  ],
  ["a link sample in code", String.raw`@[x](alpha)\@ [z](hidden)`, "x alpha z", "hidden"],
  ["a code span over a pipe", "one @a\n| [x](alpha)@", "one a x alpha", ""],
  [
    "a long run of code marks",
    "a " + "@".repeat(33) + "[x](alpha)" + "@".repeat(33),
    "a x alpha",
    "",
  ],
  ["a fenced sample", "@@@python\n[x](alpha)\n@@@\n[z](hidden)", "x alpha z", "python hidden"],
  [
    "a fence that an indented mark does not close",
    "~~~\ncode\n    ~~~\n[x](alpha)\n~~~",
    "code x alpha",
    "",
  ],
  ["a fence that ends with its quote", "> @@@\n> text\n\n[z](hidden)", "text z", "hidden"],
  ["a fence that ends with its list", "- @@@\n  text\n\n[z](hidden)", "text z", "hidden"],
  [
    "a quote mark in a fence",
    "* a\n\n  @@@\n  > b\n  [x](alpha)\n  @@@\n\n[z](hidden)",
    "a b x alpha z",
    "hidden",
  ],
  ["indented code", "    [img](alpha.png)", "img alpha png", ""],
  ["indented code in a list", "-     [x](alpha)\n- [z](hidden)", "x alpha z", "hidden"],
  ["a nested list", "- a\n\n    - b [z](hidden)", "a b z", "hidden"],
  [
    "a table",
    "| a | [z](hidden) |\n|-|-|\n| @[x](alpha)@ | ![f](secret) |",
    "a z x alpha f",
    "hidden secret",
  ],
  ["a heading above a definition", "# head\n[a]: hidden\n\n[c][a]", "head c", "hidden"],
  [
    "no link at all",
    "foo](alpha) \\[a](beta) [x](gamma\\ delta) [y](one\ntwo)",
    "foo alpha beta x gamma delta y one two",
    "",
  ],
  ["a link in a link", "[a [b](hidden) c](alpha)", "a b c alpha", "hidden"],
  ["line ends of a lone CR", "[a]: hidden\r[b]: secret\r\r[c][a]", "c", "hidden secret"],
];

const listed = (words: string) => (words === "" ? [] : words.split(" "));

const FILLER = "qa ".repeat(41_660);

const TAIL = "\n\n" + "b ".repeat(200_000);

describe("a search reads the words that the Reader shows", () => {
  it.each(CASES)("%s", (_, marks, shown, hidden) => {
    const markdown = ticked(marks);

    for (const words of [shownWords(markdown), wordsIn(projectText(markdown))]) {
      assert.deepEqual(
        listed(shown).filter((word) => !words.has(word)),
        [],
      );
      assert.deepEqual(
        listed(hidden).filter((word) => words.has(word)),
        [],
      );
    }
  });

  it("keeps the words on both sides of a picture apart", () => {
    assert.deepEqual([...shownWords("red![fox](walrus.png)blue")], ["red", "fox", "blue"]);
  });

  it.each<Case>([
    [
      "an address",
      "see [plan](https://example.org/zebra/walrus) tail",
      "plan tail",
      "zebra walrus",
    ],
    ["a code span", "some @[x](alpha/beta/gamma/delta)@ tail", "x alpha delta tail", ""],
    [
      "a fenced sample",
      "\n\n@@@\n[x](alpha)\nword [y](beta)\n@@@\n\n[z](hidden)",
      "alpha beta z",
      "hidden",
    ],
  ])("finds the same words when a long text is cut inside %s", (_, marks, shown, hidden) => {
    for (let shift = 0; shift < 60; shift += 1) {
      const text = "q".repeat(shift) + FILLER + ticked(marks) + TAIL;
      const words = shownWords(text);

      assert.ok(partChunks("post-text", text).length > 1);
      assert.deepEqual(
        listed(shown).filter((word) => !words.has(word)),
        [],
      );
      assert.deepEqual(
        listed(hidden).filter((word) => words.has(word)),
        [],
      );
    }
  });

  it.each<Case>([
    ["a fence", "\n~~~js\n\n[x](alpha)\n~~~\n\n[z](hidden)", "x alpha z", "js hidden"],
    ["links", "[z](https://example.org/hidden) ".repeat(100), "z", "example hidden"],
  ])("reads %s right after a cut between two words", (_, marks, shown, hidden) => {
    const words = shownWords("abc ".repeat(31_250) + marks + TAIL);

    assert.deepEqual(
      [...listed(shown), ...listed(hidden)].filter((word) => words.has(word)),
      listed(shown),
    );
  });

  it.each([
    ["a definition", "q" + "a ".repeat(62_499) + " [x]: visible\n\n" + "b ".repeat(460_000)],
    ["a fence", "q" + "a ".repeat(62_499) + " ~~~visible\n\n" + "b ".repeat(460_000)],
    ["a link", "a ".repeat(62_498) + " [x]" + " ".repeat(1_000_000) + "(visible)"],
  ])("keeps a word that looks like the address of %s only after the cut", (_, text) => {
    assert.ok(shownWords(text).has("visible"));
  });
});

it("finds an article by what it shows and not by the addresses behind it", async (t) => {
  const { instance } = await container(t);
  const id = await storedItem(instance.core.db, { postText: null, title: "Tools" });
  const text = [
    "![a garden wall](/api/files/items/1/img-4-0-0.png)",
    "![](/api/files/items/1/img-4-1-0.png)",
    "![](https://cdn.example/unsaved-walrus.png)",
    "Read [the plan](https://example.org/zebra-tulips) about tulips.",
  ].join("\n\n");

  await published(instance, id, { ...ARTICLE, postText: text }, text);

  const matchOf = async (query: string) => {
    const { items } = await instance.read(
      "GET",
      "/api/v1/items?q=" + query,
      ItemListResponseSchema,
    );

    return items[0]?.match?.text;
  };

  assert.deepEqual(
    [await matchOf("garden"), await matchOf("plan"), await matchOf("tulips")],
    ["a garden wall", "Read the plan about tulips.", "Read the plan about tulips."],
  );
  for (const query of ["png", "img", "zebra", "walrus"]) {
    assert.equal(await matchOf(query), undefined, query);
  }
});
