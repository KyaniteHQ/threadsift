import assert from "node:assert/strict";

import { is } from "drizzle-orm";
import { SQLiteInsertBase, SQLiteSelectBase } from "drizzle-orm/sqlite-core";

import { X_MEDIA_MAX } from "../src/core/contract/x-api-contract.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { jobLoopIdle } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { AUTHOR, AUTHOR_ID, ROOT_ID, lookup, post, searchPage, user } from "./x-api-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { xClient } from "./x-thread-client.ts";

export type XPost = Parameters<typeof post>[0];

export const ROOT_POST: XPost = { id: ROOT_ID, text: "How I built it.", replyCount: 1 };

const FIRST_READER = 1000;

export const idAfter = (offset: number) => String(BigInt(ROOT_ID) + BigInt(offset));

const numbered = <Value>(count: number, make: (at: number) => Value) =>
  Array.from({ length: count }, (_, at) => make(at));

export const followUps = (count: number, after = 0): ReadonlyArray<XPost> =>
  numbered(count, (at) => ({
    id: idAfter(after + at + 1),
    repliedTo: at === 0 ? ROOT_ID : idAfter(after + at),
    repliedToUser: AUTHOR_ID,
    text: `Part ${String(after + at + 2)} of the thread.`,
  }));

export const repliesByOthers = (count: number): ReadonlyArray<XPost> =>
  numbered(count, (at) => ({
    id: idAfter(1000 + at),
    authorId: String(FIRST_READER + at),
    repliedTo: ROOT_ID,
    text: `Comment ${String(at)}.`,
    likes: at % 7,
  }));

export const laterAnswers = (count: number, repliedTo: string): ReadonlyArray<XPost> =>
  numbered(count, (at) => ({ id: idAfter(5000 + at), repliedTo, text: `Thanks ${String(at)}.` }));

export const withVideos = (posts: ReadonlyArray<XPost>): ReadonlyArray<XPost> =>
  posts.map((each) => ({
    ...each,
    mediaKeys: numbered(X_MEDIA_MAX, (at) => `7_${each.id}${String(at)}`),
  }));

function searched(conversation: ReadonlyArray<XPost>, url: Readonly<URL>) {
  const query = url.searchParams.get("query") ?? "";
  const size = Number(url.searchParams.get("max_results"));
  const from = Number(url.searchParams.get("pagination_token") ?? 0);
  const likes = Number(/ min_likes:(\d+)/u.exec(query)?.[1] ?? 0);
  const found = conversation
    .filter(({ authorId = AUTHOR_ID }) =>
      query.includes(` -from:${AUTHOR}`)
        ? authorId !== AUTHOR_ID
        : !query.includes(` from:${AUTHOR}`) || authorId === AUTHOR_ID,
    )
    .filter((each) => (each.likes ?? 0) >= likes)
    .toSorted((first, second) => (BigInt(first.id) < BigInt(second.id) ? 1 : -1));
  const page = found.slice(from, from + size);
  const authors = new Set(page.map(({ authorId = AUTHOR_ID }) => authorId));
  const users = query.includes(` from:${AUTHOR}`)
    ? []
    : [...authors].map((id) => user(id, id === AUTHOR_ID ? AUTHOR : `reader${id}`));

  const expanded = url.searchParams.get("expansions")?.split(",") ?? [];
  const named = url.searchParams.get("tweet.fields")?.includes("in_reply_to_user_id") === true;

  return searchPage(
    page.map((each) => post(named ? each : { ...each, repliedToUser: undefined })),
    users,
    from + size < found.length ? String(from + size) : null,
    (expanded.includes("attachments.media_keys") ? page : []).flatMap(({ mediaKeys = [] }) =>
      mediaKeys.map((key) => ({ media_key: key, type: "video" })),
    ),
  );
}

export async function xConversation(beforeBatch: (sql: string) => void = () => {}) {
  const asked: Array<string> = [];
  let root = ROOT_POST;
  let conversation: ReadonlyArray<XPost> = [];
  const server = await listening((request) => {
    const url = new URL(request.url);

    if (!url.pathname.startsWith("/2/tweets/")) return new Response(null, { status: 404 });

    asked.push(url.searchParams.get("query") ?? url.pathname);

    return Response.json(
      url.pathname.startsWith("/2/tweets/search")
        ? searched(conversation, url)
        : lookup(post(root)),
    );
  });
  const instance = await Instance.start({
    secretKey: SECRET_KEY,
    xApiOrigin: server.url,
    wrapDatabase: (db) => {
      const batch = db.batch.bind(db);

      db.batch = (queries) => {
        for (const query of queries) {
          if (is(query, SQLiteInsertBase) || is(query, SQLiteSelectBase)) {
            beforeBatch(query.toSQL().sql);
          }
        }

        return batch(queries);
      };

      return db;
    },
  });

  await instance.setUp();
  assert.equal(
    (await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" })).status,
    200,
  );

  const shows = (shown: ReadonlyArray<XPost>, own: XPost = ROOT_POST) => {
    root = own;
    conversation = shown;
    instance.database.exec("delete from x_api_item_spend; delete from x_api_spend");
  };

  return {
    instance,
    asked,
    shows,
    saved: async (shown: ReadonlyArray<XPost>, own?: XPost) => {
      shows(shown, own);

      const { id } = await xClient(instance).saved({ url: xAddressOf(ROOT_ID) });

      await instance.settledItem(id);
      await jobLoopIdle(instance);

      return instance.detail(id);
    },
    close: async () => {
      await instance.close();
      await server.stop();
    },
  };
}
