import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { storedOf } from "../src/features/x/core/x-api-stored.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { listening } from "./loopback-server.ts";
import { AUTHOR, ROOT_ID, lookup, post, reads, searchPage, user } from "./x-api-fixtures.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";
import { xClient } from "./x-thread-client.ts";

describe("a read through the X API that stops short", () => {
  it("saves the post it already read when the reply search fails", async (t) => {
    const server = await listening((request: Request) =>
      new URL(request.url).pathname === `/2/tweets/${ROOT_ID}`
        ? Response.json(lookup(post({ id: ROOT_ID, text: "The post itself.", replyCount: 2 })))
        : new Response(null, { status: 503 }),
    );

    t.after(() => server.stop());

    const instance = await Instance.start({ secretKey: SECRET_KEY, xApiOrigin: server.url });

    t.after(() => instance.close());
    await instance.setUp();
    await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" });

    const saved = await xClient(instance).saved({ url: xAddressOf(ROOT_ID) });

    await instance.settledItem(saved.id);

    const { postText, xNote } = await instance.detail(saved.id);

    assert.deepEqual([postText, xNote], ["The post itself.", "api-replies-unanswered"]);
  });

  it("keeps the X API Bearer token out of the line it logs for a request that failed", async (t) => {
    const logged = t.mock.method(console, "error", () => {});
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    t.after(() => instance.close());
    await instance.setUp();
    await instance.send("PUT", "/api/settings/x-api", { token: "synthetic-bearer" });
    await instance.send("POST", "/api/settings/x-api/verify");

    const lines = logged.mock.calls.map(({ arguments: args }) => String(args));

    assert.ok(lines.some((line) => line.includes("x-api-request-failed")));
    assert.ok(lines.every((line) => !line.includes("synthetic-bearer")));
  });
});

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
