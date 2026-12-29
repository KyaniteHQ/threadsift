import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { AI_INPUT_BYTES } from "../src/core/contract/ai-contract.ts";
import { utf8Length } from "../src/core/contract/encoding.ts";
import { signedInInstance } from "./instance.ts";
import type { Instance } from "./instance.ts";
import { paste, saveProvider } from "./library-fixtures.ts";
import { addTag, mergeModel, weeklyCheck } from "./merge-model.ts";
import type { MergeModel } from "./merge-model.ts";

const longName = (index: number) => `a long tag name ${String(index).padStart(4, "0")}`;

describe("a library whose names fit one request", () => {
  let instance: Instance;
  let model: MergeModel;

  beforeAll(async () => {
    model = await mergeModel();
    instance = await signedInInstance();
    await paste(instance, "one", { title: "One", tags: ["postgres", "postgresql"] });
    await saveProvider(instance, `${model.url}/v1`);
  });

  afterAll(async () => {
    await instance.close();
    await model.stop();
  });

  it("is asked about again only once a name is new since the last finished check", async () => {
    assert.equal(await weeklyCheck(instance), "done");
    assert.equal(await weeklyCheck(instance), "not asked");
    addTag(instance, "postgre sql");
    assert.equal(await weeklyCheck(instance), "done");
    assert.equal(model.asked.at(-1)?.sent.at(-1)?.name, "postgre sql");
  });
});

describe("a library whose names do not fit one request", () => {
  let instance: Instance;
  let model: MergeModel;

  beforeAll(async () => {
    model = await mergeModel();
    instance = await signedInInstance();
    await paste(instance, "one", { title: "One" });
    await paste(instance, "two", { title: "Two" });

    const numbers =
      "with recursive n(i) as (select 0 union all select i + 1 from n where i < 499) select i from n";

    instance.database.exec(
      `insert into tags (key, name) select printf('a long tag name %04d', i), printf('a long tag name %04d', i) from (${numbers})`,
    );
    instance.database.exec(
      "insert into item_tags (item_id, tag_id) select i.id, t.id from items as i join tags as t on i.id = (select min(id) from items) or t.name >= ?",
      longName(400),
    );
    await saveProvider(instance, `${model.url}/v1`);
  });

  afterAll(async () => {
    await instance.close();
    await model.stop();
  });

  it("sends every new name in the end, each time beside the most used ones", async () => {
    const all = instance.database
      .rows(z.object({ name: z.string() }), "select name from tags order by id")
      .map(({ name }) => name);
    const met = new Set<string>();

    const checked = async (checks: number): Promise<number> => {
      if ((await weeklyCheck(instance)) === "not asked") return checks;

      const { input = "", sent = [] } = model.asked.at(-1) ?? {};
      const names = sent.map(({ name }) => name);

      assert.ok(checks < 4);
      assert.ok(utf8Length(input) <= AI_INPUT_BYTES);
      assert.ok(all.slice(400).every((name) => names.includes(name)));
      for (const name of names) met.add(name);

      return checked(checks + 1);
    };

    assert.ok((await checked(0)) > 1);
    assert.equal(met.size, all.length);
  });
});
