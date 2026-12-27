import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import { EXPORT_FILES_ROOT, ITEM_FILES_ROOT } from "../src/core/contract/file-keys.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { listedKeys } from "../src/core/stored-files/file-pages.ts";
import { storedPostIds } from "../src/features/x/core/x-check-ids.ts";
import { chatModel } from "./chat-model.ts";
import { readyExport } from "./export-restore-fixtures.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { AUTHOR, AUTHOR_ID, ROOT_ID, lookup, photo, post, searchPage } from "./x-api-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { xClient } from "./x-thread-client.ts";

const idAfter = (offset: bigint) => String(BigInt(ROOT_ID) + offset);

const PARTS = {
  own: { id: ROOT_ID, words: "Zebras count every striped page before the morning backup runs" },
  quoted: { id: idAfter(-9n), words: "Walruses fold the broken index into a second hidden drawer" },
  followUp: {
    id: idAfter(1n),
    words: "Ospreys repeat the restore until each checksum finally matches again",
  },
  kept: { id: idAfter(2n), words: "Badgers verify the copied ledger under one bright yellow lamp" },
  plain: {
    id: idAfter(3n),
    words: "Newts whisper about journals that nobody ever truncates on time",
  },
} as const;

type Part = keyof typeof PARTS;

const NameSchema = z.object({ name: z.string() });

const CellsSchema = z.record(z.string(), z.unknown());

const nameOf = (part: Part) => `Name of ${part}`;

const pictureOf = (part: Part) => `https://pbs.twimg.com/media/${part}.jpg`;

const faceOf = (part: Part) => `https://pbs.twimg.com/profile_images/1/${part}.jpg`;

const user = (id: string, username: string, part: Part) => ({
  id,
  username,
  name: nameOf(part),
  profile_image_url: faceOf(part),
});

const PLACES = [
  "ai_tasks.result",
  "digests.key_points",
  "digests.summary",
  "digests.title",
  "files of exports/",
  "highlights.exact",
  "items.post_text",
  "items.title",
  "log_entries.title",
  "media.source_url",
  "related_items.reason",
  "search_index.body",
  "search_parts.body",
  "thread_comments.body",
  "topic_pages.overview",
  "x_authors.display_name",
];

function answered(path: string) {
  const { own, quoted, followUp, kept, plain } = PARTS;

  if (path.startsWith("/2/tweets/search")) {
    return searchPage(
      [
        post({ id: followUp.id, text: followUp.words, repliedTo: ROOT_ID }),
        post({ id: kept.id, authorId: "81", text: kept.words, repliedTo: ROOT_ID, likes: 9 }),
        post({ id: plain.id, authorId: "82", text: plain.words, repliedTo: ROOT_ID }),
      ],
      [user("81", "badger", "kept"), user("82", "newt", "plain")],
    );
  }

  const quote = post({
    id: quoted.id,
    authorId: "83",
    text: quoted.words,
    conversationId: quoted.id,
    mediaKeys: ["quoted"],
  });

  return lookup(
    path.endsWith(quoted.id)
      ? quote
      : post({ id: own.id, text: own.words, quotes: quoted.id, replyCount: 3, mediaKeys: ["own"] }),
    {
      users: [user(AUTHOR_ID, AUTHOR, "own"), user("83", "walrus", "quoted")],
      tweets: [quote],
      media: [photo("own", pictureOf("own")), photo("quoted", pictureOf("quoted"))],
    },
  );
}

const TOPIC = "Backups";

function repeating({ input }: Readonly<{ input: string }>) {
  const said = Object.values(PARTS).flatMap(({ words }) => (input.includes(words) ? [words] : []));
  const [first = "Nothing said"] = said;
  const candidate = /"candidates":\[\{"id":(\d+)/u.exec(input)?.[1];

  if (candidate !== undefined) return { picks: [{ item: Number(candidate), reason: first }] };

  const added = /"added":\[\{"id":(\d+)/u.exec(input)?.[1];

  if (added !== undefined) {
    return { lines: [{ text: first, items: [Number(added)] }], unchanged: false };
  }

  return {
    title: first,
    topic: TOPIC,
    tags: ["backups"],
    summary: first,
    keyPoints: said.length === 0 ? [first] : said,
    keptComments: input.includes(PARTS.kept.id) ? [PARTS.kept.id] : [],
  };
}

async function readAndDigested(t: TestContext) {
  const server = await listening((request) =>
    Response.json(answered(new URL(request.url).pathname)),
  );
  const model = await chatModel(repeating);
  const instance = await Instance.start({ secretKey: SECRET_KEY, xApiOrigin: server.url });

  t.onTestFinished(async () => {
    await instance.close();
    await model.stop();
    await server.stop();
  });
  await instance.setUp();
  vi.spyOn(instance.core.network, "get").mockRejectedValue(new Error("The pictures are away"));
  await paste(instance, "beside", { title: "Beside", topic: TOPIC, tags: ["backups"] });
  await instance.send("PUT", "/api/settings/x-api", { token: "synthetic" });

  const { id } = await xClient(instance).saved({
    url: `https://x.com/${AUTHOR}/status/${ROOT_ID}`,
  });

  await idle(instance);
  await highlighted(instance, id);
  await instance.send("PUT", "/api/settings/ai", {
    provider: "openai-compatible",
    baseUrl: `${model.url}/v1`,
    model: "offline",
    key: "not-used",
  });
  await idle(instance);
  await readyExport(instance);

  return instance;
}

const idle = (instance: Instance) =>
  until(
    "no job is due",
    () =>
      instance.database.rowCount(
        "jobs",
        `state = 'running' or (state = 'queued' and next_attempt_at <= ${String(Date.now())})`,
      ),
    (due) => due === 0,
  );

async function highlighted(instance: Instance, itemId: number) {
  const { postText } = await instance.detail(itemId);

  for (const [part, { id, words }] of Object.entries(PARTS)) {
    const comment = part === "kept" || part === "plain";
    const { revisions } = (await instance.detail(itemId)).highlights;
    const answer = await instance.send("POST", `/api/items/${String(itemId)}/highlights`, {
      target: comment ? { kind: "comment", commentId: id } : { kind: "post" },
      revision: comment ? revisions.comments : revisions.post,
      selector: selectorIn(projectText(comment ? words : (postText ?? "")), words),
    });

    assert.equal(answer.status, 201, answer.body);
  }
}

async function placesOf(
  { database, core }: Instance,
  parts: ReadonlyArray<Part>,
): Promise<ReadonlyArray<string>> {
  const marks = parts.flatMap((part) => [
    PARTS[part].words,
    nameOf(part),
    pictureOf(part),
    faceOf(part),
  ]);
  const holds = (text: string) => marks.some((mark) => text.includes(mark));
  const cells = database
    .rows(NameSchema, "select name from sqlite_schema where type = 'table'")
    .flatMap(({ name }) =>
      database
        .rows(CellsSchema, `select * from "${name}"`)
        .flatMap((row) =>
          Object.entries(row).flatMap(([column, cell]) =>
            typeof cell === "string" && holds(cell) ? [`${name}.${column}`] : [],
          ),
        ),
    );
  const files = await Promise.all(
    [ITEM_FILES_ROOT, EXPORT_FILES_ROOT].map(async (root) => {
      const bodies = await Promise.all(
        (await listedKeys(core.files, root)).map((key) => core.files.get(key)),
      );
      const texts = await Promise.all(bodies.map((body) => new Response(body).text()));

      return texts.some((text) => holds(text)) ? [`files of ${root}`] : [];
    }),
  );

  return [...new Set([...cells, ...files.flat()])].toSorted();
}

async function copiesLeft(
  instance: Instance,
  parts: ReadonlyArray<Part>,
): Promise<ReadonlyArray<string>> {
  const [part, ...rest] = parts;

  if (part === undefined) return [];

  const { db } = instance.core;
  const { id } = PARTS[part];

  assert.ok((await storedPostIds(db)).includes(id), `the Daily check asks X about ${part}`);
  await readyExport(instance);
  await appliedUnderLease(instance, [{ id, action: "delete" }], Date.now());
  await idle(instance);

  const left = (await placesOf(instance, [part])).map((place) => `${part} in ${place}`);

  return left.concat(await copiesLeft(instance, rest));
}

describe("an X post that X reports gone", () => {
  it("has its words, author and pictures only in known places, and leaves none of them there", async (t) => {
    const instance = await readAndDigested(t);

    assert.deepEqual(
      await placesOf(instance, ["own", "quoted", "followUp", "kept", "plain"]),
      PLACES,
    );
    assert.deepEqual(
      await copiesLeft(instance, ["plain", "quoted", "followUp", "kept", "own"]),
      [],
    );
  });

  it("leaves no copy of a reply that the stored thread no longer holds", async (t) => {
    const instance = await readAndDigested(t);

    instance.database.exec("delete from thread_comments where source = 'x'");
    assert.deepEqual(await copiesLeft(instance, ["plain", "kept"]), []);
  });
});
