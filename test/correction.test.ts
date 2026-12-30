import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { indexed } from "./reading-fixtures.ts";
import { holdLibrary } from "./restore-fixtures.ts";
import { tidiedLibrary } from "./tidying-fixtures.ts";
import type { TidiedLibrary } from "./tidying-fixtures.ts";

let library: TidiedLibrary;

const revised = async (id: number, fields: Readonly<Record<string, string | Array<string>>>) => ({
  id,
  revision: await library.revision(id),
  ...fields,
});

const relatedTitles = async () =>
  (await library.instance.detail(2)).related.map(({ title }) => title);

beforeEach(async () => {
  library = await tidiedLibrary();
});

afterEach(() => library[Symbol.asyncDispose]());

describe("a correction by an agent", () => {
  it("changes several Items in one call, and one Undo gives back all of it", async () => {
    library.instance.database.exec(
      "insert into related_items (item_id, related_id, position, reason) values (2, 1, 0, 'Same subject')",
    );

    const before = await library.items();
    const changes = await Promise.all([
      revised(1, { title: "Ownership rules" }),
      revised(5, { topic: "ai  TOOLS", tags: ["Forecast", "MAPS"] }),
      revised(6, { tags: [] }),
    ]);
    const { status, body } = await library.correcting(changes);

    const [line] = await library.shown();
    const id = line?.id ?? 0;
    const revisions = await Promise.all(
      [1, 5, 6].map(async (item) => ({ id: item, revision: await library.revision(item) })),
    );

    assert.deepEqual([status, body], [200, { items: revisions }]);
    assert.deepEqual(
      (await library.items()).map(({ title, topic, tags }) => [title, topic, tags]),
      [
        ["Ownership rules", "Rust", ["rustlang", "memory"]],
        ...before.slice(1, 4).map(({ title, topic, tags }) => [title, topic, tags]),
        ["Weather map", "AI tools", ["Forecast", "maps"]],
        [null, "Rust", []],
      ],
    );
    assert.deepEqual([line?.caller, line?.items], ["Shell agent", 3]);
    assert.deepEqual(await library.found("ownership"), [1]);
    assert.deepEqual(await library.found("borrow"), []);
    assert.deepEqual(await relatedTitles(), ["Ownership rules"]);

    assert.deepEqual((await library.correcting(changes)).body, { items: revisions });
    assert.equal(library.instance.database.rowCount("tidyings"), 1);

    assert.equal(await library.undone(id), 0);
    assert.deepEqual(await library.items(), before);
    assert.deepEqual(await library.found("ownership"), []);
    assert.deepEqual(await library.found("borrow"), [1]);
    assert.deepEqual(await relatedTitles(), ["Borrow checker"]);
  });

  it("is refused as a whole when one Item changed after the read, also between its read and its write", async () => {
    const changes = await Promise.all([
      revised(1, { title: "Ownership rules" }),
      revised(5, { topic: "Climate" }),
    ]);
    const before = await library.items();
    const { status, body } = await library.correcting(changes, () => {
      library.instance.database.exec("update items set title = 'Another' where id = 5");
    });

    assert.equal(status, 409);
    assert.ok("code" in body);
    assert.deepEqual(body.items, [{ id: 5, revision: await library.revision(5) }]);
    assert.deepEqual((await library.correcting(changes)).body, body);
    assert.deepEqual(await library.items(), before);
    assert.equal(library.instance.database.rowCount("tidyings"), 0);
  });

  it.each([
    {
      change: "gets another title",
      script: "update digests set title = 'Other' where item_id = 1",
    },
    { change: "is deleted", script: "delete from items where id = 1" },
  ])(
    "is refused as a whole when an Item that already had its values $change",
    async ({ script }) => {
      const changes = await Promise.all([
        revised(1, { title: "Borrow checker" }),
        revised(5, { topic: "Climate" }),
      ]);
      const before = await library.item(5);
      const { status } = await library.correcting(changes, () => {
        library.instance.database.exec(script);
      });

      assert.equal(status, script.startsWith("delete") ? 404 : 409);
      assert.deepEqual(await library.item(5), before);
      assert.equal(library.instance.database.rowCount("tidyings"), 0);
    },
  );

  it("gives a new name that it spells in two ways one spelling, in the library and in the search", async () => {
    const changes = await Promise.all([
      revised(1, { topic: "Climate", tags: ["Storms"] }),
      revised(5, { topic: "Ｃｌｉｍａｔｅ", tags: ["Ｓｔｏｒｍｓ"] }),
    ]);

    assert.equal((await library.correcting(changes)).status, 200);

    const found = async () => [
      await library.item(5),
      await library.found("climate"),
      await library.found("storms"),
    ];
    const [fifth, ...hits] = await found();

    assert.partialDeepStrictEqual(fifth, { topic: "Climate", tags: ["Storms"] });
    assert.deepEqual(hits, [
      [1, 5],
      [1, 5],
    ]);
    await indexed(library.instance);
    assert.deepEqual(await found(), [fifth, ...hits]);
  });

  it("is refused in another library, while a Restore holds this one, and for a request that cannot be met", async () => {
    const [first, sixth] = await Promise.all([revised(1, {}), revised(6, {})]);
    const good = { ...first, title: "Ownership rules" };
    const before = await library.items();
    const refused = {
      "an unknown Item": [404, [good, { id: 99, revision: 1, topic: "Rust" }]],
      "a title without a Digest": [400, [good, { ...sixth, title: "A title" }]],
      "the same Item twice": [400, [good, good]],
      "an Item without a change": [400, [good, sixth]],
      "the same Tag twice": [400, [{ ...first, tags: ["Maps", "maps"] }]],
      "four Tags": [400, [{ ...first, tags: ["a", "b", "c", "d"] }]],
      "an empty name": [400, [{ ...first, topic: " " }]],
    } as const;

    const statuses = await Promise.all(
      Object.entries(refused).map(async ([why, [, changes]]) => [
        why,
        (await library.correcting([...changes])).status,
      ]),
    );

    assert.deepEqual(
      statuses,
      Object.entries(refused).map(([why, [status]]) => [why, status]),
    );
    assert.equal((await library.correcting([good], undefined, "another")).status, 412);
    holdLibrary(library.instance, "running", null);
    assert.equal((await library.correcting([good])).status, 503);
    library.instance.database.exec("delete from restores");

    const replaced = () => {
      library.instance.database.exec("update database_identity set value = 'restored'");
    };

    assert.equal((await library.correcting([good], replaced)).status, 412);
    assert.deepEqual(await library.items(), before);
    assert.equal(library.instance.database.rowCount("tidyings"), 0);
  });

  it("stands when the AI answers a Tidying that read the old title, and the others change", async () => {
    await library.tidy(
      { topics: [["Weather", "Climate"]], tags: [["agents", "AI agents"]] },
      new Map([
        [
          "during",
          async () => {
            await library.correcting([await revised(5, { title: "Cloud map" })]);
          },
        ],
      ]),
    );

    const [fourth, fifth] = await Promise.all([library.item(4), library.item(5)]);

    assert.deepEqual([fifth.title, fifth.topic], ["Cloud map", "Weather"]);
    assert.deepEqual(fourth.tags, ["prompting", "AI agents"]);
    assert.equal(library.asked.length, 1);
    assert.deepEqual(
      (await library.shown()).map(({ caller }) => caller),
      [null, "Shell agent"],
    );
  });
});
