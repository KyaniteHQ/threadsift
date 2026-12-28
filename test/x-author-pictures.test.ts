import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { XThreadSchema } from "../src/core/contract/x-wire.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { namedItem, pictured, picturesOf, quoting } from "./x-picture-fixtures.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

const idAt = (offset: number) => String(1_900_000_000_000_000_100n + BigInt(offset));

describe("the Daily check removes the picture of an author whose post X reports gone", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const gone = (id: string) => appliedUnderLease(instance, [{ id, action: "delete" }], Date.now());

  it("removes the row and the stored picture of an author whose only post X reports gone, and keeps the others", async () => {
    const itemId = await namedItem(instance, idAt(0), quoting(idAt(0), idAt(-10)));
    const kept = await pictured(instance, itemId, "someone");

    await pictured(instance, itemId, "carol");
    assert.deepEqual(await gone(idAt(-10)), { kind: "applied", removed: 1, refreshed: 0 });

    assert.deepEqual(await picturesOf(instance, itemId), {
      rows: [["someone", kept, "stored"]],
      files: [kept],
      routes: ["someone"],
      mediaRows: 1,
    });
  });

  it("removes a quoted post's photo and author picture and a withdrawn reply's author picture, and nothing of another Item", async () => {
    const saved = async (offset: number) => {
      const id = idAt(offset);
      const quoted = idAt(offset - 10);
      const answer = idAt(offset + 1);
      const itemId = insertedXItem(instance, id);
      const photo = `items/${String(itemId)}/img-1-1-0.png`;
      const { post } = quoting(id, quoted, `![a photo](/api/files/${photo})`);
      const read = XThreadSchema.parse(thread([reply(BigInt(answer), id)], { id }));

      await namedItem(instance, id, { ...read, post });
      await instance.core.files.put(photo, new TextEncoder().encode("photo"));
      instance.database.exec(
        "insert into media (item_id, source_url, position, outcome, file_key, content_type, size, role, alt) values (?, 'https://pbs.twimg.com/media/quoted.png', 0, 'stored', ?, 'image/png', 5, 'photo', '')",
        itemId,
        photo,
      );

      return {
        itemId,
        quoted,
        answer,
        photo,
        own: await pictured(instance, itemId, "someone"),
        carol: await pictured(instance, itemId, "carol"),
        bob: await pictured(instance, itemId, "bob"),
      };
    };
    const item = await saved(100);
    const other = await saved(200);
    const untouched = await picturesOf(instance, other.itemId);

    assert.equal(untouched.mediaRows, 4);
    assert.deepEqual(untouched.files, [other.photo, other.own, other.carol, other.bob].toSorted());

    assert.deepEqual(await gone(item.quoted), { kind: "applied", removed: 1, refreshed: 0 });
    assert.deepEqual(await picturesOf(instance, item.itemId), {
      rows: [
        ["bob", item.bob, "stored"],
        ["someone", item.own, "stored"],
      ],
      files: [item.own, item.bob].toSorted(),
      routes: ["bob", "someone"],
      mediaRows: 2,
    });

    assert.deepEqual(await gone(item.answer), { kind: "applied", removed: 1, refreshed: 0 });
    assert.deepEqual(await picturesOf(instance, item.itemId), {
      rows: [["someone", item.own, "stored"]],
      files: [item.own],
      routes: ["someone"],
      mediaRows: 1,
    });
    assert.deepEqual(await picturesOf(instance, other.itemId), untouched);
  });
});
