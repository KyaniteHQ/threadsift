import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { projectText } from "../src/core/contract/text-projection.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { thread } from "./x-thread-fixtures.ts";

const OWN = "The post's own words, which X still shows.";

const PartSchema = z.object({ body: z.string() });

describe("a post of an X Item that a refresh changed or left out, and that X then reports gone, leaves none of its words in the Item", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  const stored = async (
    id: string,
    quoted: Readonly<{ id: string; text: string }> | null,
    digested = true,
  ) => {
    const value = thread([], { id, text: OWN });
    const item = await xClient(instance).saved({
      url: `https://x.com/someone/status/${id}`,
      content: JSON.stringify({
        ...value,
        post: {
          ...value.post,
          quoted:
            quoted === null
              ? []
              : [{ ...quoted, author: "carol", postedAt: "2026-03-04T08:00:00Z" }],
        },
      }),
      ...(digested ? { digest: { ...DIGEST, keptComments: [] } } : null),
    });

    await instance.settledItem(item.id);

    return instance.detail(item.id);
  };

  const marked = async (detail: Awaited<ReturnType<typeof stored>>, passage: string) => {
    const answer = await instance.send("POST", `/api/items/${String(detail.id)}/highlights`, {
      target: { kind: "post" },
      revision: detail.highlights.revisions.post,
      selector: selectorIn(projectText(detail.postText ?? ""), passage),
    });

    assert.equal(answer.status, 201, answer.body);
  };

  const gone = (id: string) => appliedUnderLease(instance, [{ id, action: "delete" }], Date.now());

  it("removes a Highlight that a refresh no longer found, with its search entry, and keeps the one on the post's own words, when X reports the quoted post gone", async () => {
    const id = "1000000000000000913";
    const quoted = "1000000000000000813";
    const first = await stored(id, {
      id: quoted,
      text: "The quoted words, which X withdrew later.",
    });

    await marked(first, "own words");
    await marked(first, "quoted words, which X withdrew");

    const edited = await stored(id, { id: quoted, text: "An edited quote with other text." });

    assert.deepEqual(
      edited.highlights.items.map(({ selector, status }) => [selector.exact, status]),
      [
        ["own words", "attached"],
        ["quoted words, which X withdrew", "unattached"],
      ],
    );
    assert.deepEqual(await gone(quoted), { kind: "applied", removed: 1, refreshed: 0 });

    const cut = await instance.detail(first.id);

    assert.deepEqual(
      cut.highlights.items.map(({ selector, status }) => [selector.exact, status]),
      [["own words", "attached"]],
    );
    assert.deepEqual(
      instance.database.rows(
        PartSchema,
        "select body from search_parts where item_id = ? and kind = 'highlight'",
        first.id,
      ),
      [{ body: "own words" }],
    );
  });

  it("removes the Digest that was made from a quoted post, and the Highlight on that post, when a refresh left the post out and X then reports it gone, and reads nothing again", async () => {
    const id = "1000000000000000912";
    const quoted = "1000000000000000812";
    const first = await stored(id, { id: quoted, text: "The quoted words, which X withdrew." });

    await marked(first, "quoted words");

    const refreshed = await stored(id, null, false);
    const fetches = () =>
      instance.database.rowCount("jobs", "kind = 'fetch' and item_id = ?", first.id);
    const opened = fetches();

    assert.deepEqual(
      [refreshed.postText, refreshed.digest?.summary, refreshed.digestFailure],
      [OWN, DIGEST.summary, "provider-unset"],
    );
    const applied = await gone(quoted);
    const withdrawn = await instance.detail(first.id);

    assert.deepEqual([withdrawn.digest, withdrawn.digestTitle], [null, null]);
    assert.deepEqual(withdrawn.highlights.items, []);
    assert.deepEqual([withdrawn.postText, fetches()], [OWN, opened]);
    assert.deepEqual(applied, { kind: "applied", removed: 1, refreshed: 0 });
    assert.equal(
      instance.database.rowCount(
        "search_parts",
        "item_id = ? and kind not in ('title', 'post-text')",
        first.id,
      ),
      0,
    );
  });
});
