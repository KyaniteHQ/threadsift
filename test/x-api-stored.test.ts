import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { storedOf } from "../src/features/x/core/x-api-stored.ts";
import { Instance } from "./instance.ts";
import { AUTHOR, ROOT_ID, lookup, post, reads, searchPage, user } from "./x-api-fixtures.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";

describe("the thread that the X API reader stores tells the post author's replies by the account that wrote each", () => {
  it("takes a reply for another person's when its account is not the post author's and has the author's handle", async (t) => {
    const instance = await Instance.start();

    t.after(() => instance.close());

    const [answer, nested] = ["1900000000000000101", "1900000000000000102"];
    const read = await storedOf(
      instance.core.db,
      insertedXItem(instance, ROOT_ID),
      reads(lookup(post({ id: ROOT_ID, replyCount: 2 })), {
        searches: [
          {
            step: "replies",
            page: searchPage(
              [
                post({ id: answer, authorId: "72", repliedTo: ROOT_ID }),
                post({ id: nested, authorId: "73", repliedTo: answer }),
              ],
              [user("72", "first_reader"), user("73", AUTHOR)],
            ),
          },
        ],
      }),
      null,
    );

    assert.equal(read.status, "x-api");
    assert.deepEqual(
      read.thread.nodes.map(({ id, byAuthor }) => [id, byAuthor]),
      [
        [answer, false],
        [nested, false],
      ],
    );
  });
});
