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
import { plantedRow } from "./planted-row.ts";
import { AUTHOR, AUTHOR_ID, ROOT_ID, lookup, photo, post, searchPage } from "./x-api-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { xClient } from "./x-thread-client.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

const LINK = `https://x.com/${AUTHOR}/status/${ROOT_ID}`;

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

const PART_NAMES = ["quoted", "plain", "followUp", "kept", "own"] as const;

type Part = (typeof PART_NAMES)[number];

const MarkSchema = z.object({ mark: z.string() });

const NameSchema = z.object({ name: z.string() });

const TABLES_ABOUT_AN_ITEM = `select name from sqlite_schema where type = 'table' and exists (select 1 from pragma_foreign_key_list(name) where "table" = 'items') order by name`;

const CellsSchema = z.record(z.string(), z.unknown());

const wordsIn = (part: Part, from: number, to: number) =>
  PARTS[part].words.split(" ").slice(from, to).join(" ");

const HIGHLIGHTED = [3, 6] as const;

const markOf = (part: Part) => wordsIn(part, ...HIGHLIGHTED);

const ADDRESS = /https?:\/\/[^\s"]+/gu;

const handleOf = (part: Part) => (part === "own" || part === "followUp" ? AUTHOR : `by_${part}`);

const nameOf = (part: Part) => `Name of ${part}`;

const pictureOf = (part: Part) => `https://pbs.twimg.com/media/${part}.jpg`;

const faceOf = (part: Part) => `https://pbs.twimg.com/profile_images/1/${part}.jpg`;

const user = (id: string, part: Part) => ({
  id,
  username: handleOf(part),
  name: nameOf(part),
  profile_image_url: faceOf(part),
});

const PLACES = [
  "ai_tasks.result of digest",
  "digests.key_points",
  "digests.summary",
  "digests.title",
  "files of exports/",
  "highlights.exact",
  "highlights.prefix",
  "highlights.suffix",
  "items.author of x-post",
  "items.post_text of x-post",
  "items.title of x-post",
  "log_entries.title",
  "media.source_url of image",
  "related_items.reason",
  "search_index.body",
  "search_parts.body of comment",
  "search_parts.body of digest-title",
  "search_parts.body of highlight",
  "search_parts.body of post-text",
  "search_parts.body of summary",
  "search_parts.body of title",
  "search_parts.folded of comment",
  "search_parts.folded of digest-title",
  "search_parts.folded of highlight",
  "search_parts.folded of post-text",
  "search_parts.folded of summary",
  "search_parts.folded of title",
  "search_words.folded",
  "thread_comments.author of comment",
  "thread_comments.body of comment",
  "topic_pages.overview",
  "x_authors.display_name",
  "x_authors.handle",
  "x_posts.author",
];

const LINK_OF_ANOTHER_POST = {
  used: "\n\nSee [guide]",
  defined: "\n\n[guide]: https://example.com/guide",
};

function answered(path: string) {
  const { own, quoted, followUp, kept, plain } = PARTS;

  if (path.startsWith("/2/tweets/search")) {
    return searchPage(
      [
        post({
          id: followUp.id,
          text: `${followUp.words}${LINK_OF_ANOTHER_POST.defined}`,
          repliedTo: ROOT_ID,
        }),
        post({ id: kept.id, authorId: "81", text: kept.words, repliedTo: ROOT_ID, likes: 9 }),
        post({ id: plain.id, authorId: "82", text: plain.words, repliedTo: ROOT_ID }),
      ],
      [user("81", "kept"), user("82", "plain")],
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
      : post({
          id: own.id,
          text: `${own.words}${LINK_OF_ANOTHER_POST.used}`,
          quotes: quoted.id,
          replyCount: 3,
          mediaKeys: ["own"],
        }),
    {
      users: [user(AUTHOR_ID, "own"), user("83", "quoted")],
      tweets: [quote],
      media: [photo("own", pictureOf("own")), photo("quoted", pictureOf("quoted"))],
    },
  );
}

const TOPIC = "Backups";

const EntriesSchema = z
  .tuple([z.looseObject({ id: z.number() })])
  .rest(z.looseObject({ id: z.number() }));

const EntriesSentSchema = z.union([
  z
    .object({ candidates: EntriesSchema })
    .transform(({ candidates }) => ({ kind: "candidates" as const, list: candidates })),
  z
    .object({ added: EntriesSchema })
    .transform(({ added }) => ({ kind: "added" as const, list: added })),
]);

const sentEntries = (input: string) =>
  input.startsWith('{"') && /"(?:candidates|added)":\[\{/u.test(input)
    ? EntriesSentSchema.parse(JSON.parse(input))
    : null;

function repeating({ input }: Readonly<{ input: string }>) {
  const said = Object.values(PARTS).flatMap(({ words }) => (input.includes(words) ? [words] : []));
  const [first = "Nothing said"] = said;
  const entries = sentEntries(input);

  if (entries !== null) {
    const { id } =
      entries.list.find((entry) => JSON.stringify(entry).includes(first)) ?? entries.list[0];

    return entries.kind === "candidates"
      ? { picks: [{ item: id, reason: first }] }
      : { lines: [{ text: first, items: [id] }], unchanged: false };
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

  const { id } = await xClient(instance).saved({ url: LINK });

  await idle(instance);
  await highlighted(instance, id);
  await instance.send("PUT", "/api/settings/ai", {
    provider: "openai-compatible",
    baseUrl: `${model.url}/v1`,
    model: "offline",
    key: "not-used",
  });
  await idle(instance);
  await paste(instance, "later", { title: "Later", topic: TOPIC, tags: ["backups"] });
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

  for (const part of PART_NAMES) {
    const { id, words } = PARTS[part];
    const comment = part === "kept" || part === "plain";
    const { revisions } = (await instance.detail(itemId)).highlights;
    const answer = await instance.send("POST", `/api/items/${String(itemId)}/highlights`, {
      target: comment ? { kind: "comment", commentId: id } : { kind: "post" },
      revision: comment ? revisions.comments : revisions.post,
      selector: selectorIn(projectText(comment ? words : (postText ?? "")), markOf(part)),
    });

    assert.equal(answer.status, 201, answer.body);
  }
}

async function placesOf(
  { database, core }: Instance,
  parts: ReadonlyArray<Part>,
): Promise<ReadonlyArray<string>> {
  const marks = parts.flatMap((part) => [
    ...[0, 3, 6].map((from) => wordsIn(part, from, from + 3)),
    nameOf(part),
    pictureOf(part),
    faceOf(part),
  ]);
  const handles = parts.flatMap((part) => (part === "followUp" ? [] : [handleOf(part)]));
  const holds = (text: string) =>
    marks.some((mark) => text.includes(mark)) ||
    handles.some((handle) => text.replaceAll(ADDRESS, "").includes(handle));
  const cells = database
    .rows(NameSchema, "select name from sqlite_schema where type = 'table'")
    .flatMap(({ name }) =>
      database
        .rows(CellsSchema, `select * from "${name}"`)
        .flatMap((row) =>
          Object.entries(row).flatMap(([column, cell]) =>
            typeof cell === "string" && holds(cell)
              ? [`${name}.${column}${typeof row["kind"] === "string" ? ` of ${row["kind"]}` : ""}`]
              : [],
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

const OWN_RECORDS = /^(?:media|thread_comments|x_authors|x_posts)\./u;

async function ownRecordsOf(
  instance: Instance,
  parts: ReadonlyArray<Part>,
): Promise<ReadonlyArray<string>> {
  const records: Array<string> = [];

  for (const part of parts) {
    for (const place of await placesOf(instance, [part])) {
      if (OWN_RECORDS.test(place)) records.push(`the ${place} of ${part}`);
    }
  }

  return records;
}

const marksOf = ({ database }: Instance) =>
  database
    .rows(MarkSchema, "select exact || ' ' || status as mark from highlights order by id")
    .map(({ mark }) => mark);

async function faultsOf(
  instance: Instance,
  parts: ReadonlyArray<Part>,
): Promise<ReadonlyArray<string>> {
  const [part, ...rest] = parts;

  if (part === undefined) return [];

  const { id } = PARTS[part];
  const asked = (await storedPostIds(instance.core.db)).includes(id);

  await readyExport(instance);

  const marks = marksOf(instance);
  const records = await ownRecordsOf(instance, rest);

  const failed = await appliedUnderLease(instance, [{ id, action: "delete" }], Date.now()).then(
    () => [],
    (error: unknown) => [`the removal of ${part} failed with ${String(error)}`],
  );

  await idle(instance);

  const kept = marksOf(instance);
  const left = await ownRecordsOf(instance, rest);
  const lost = marks.filter(
    (mark) =>
      mark !== `${markOf(part)} attached` &&
      mark !== `${markOf(part)} gone` &&
      !kept.includes(mark),
  );

  return [
    ...(asked ? [] : [`${part} is not among the posts that the Daily check asks X about`]),
    ...failed,
    ...records.flatMap((record) => (left.includes(record) ? [] : [`${part} took ${record} along`])),
    ...lost.map((mark) => `${part} took the Highlight on "${mark}" along`),
    ...(await placesOf(instance, [part])).map((place) => `${part} is still in ${place}`),
    ...(await faultsOf(instance, rest)),
  ];
}

async function readWithoutTheQuote(t: TestContext) {
  const instance = await readAndDigested(t);
  const { own, followUp, kept, plain } = PARTS;
  const { saved } = xClient(instance);

  instance.database.exec("delete from settings");
  await saved({
    url: LINK,
    content: JSON.stringify(
      thread(
        [
          reply(BigInt(followUp.id), own.id, { author: AUTHOR, text: followUp.words }),
          reply(BigInt(kept.id), own.id, { text: kept.words }),
          reply(BigInt(plain.id), own.id, { text: plain.words }),
        ],
        { id: own.id, author: AUTHOR, text: own.words },
      ),
    ),
  });
  await idle(instance);

  assert.ok((await placesOf(instance, ["quoted"])).includes("highlights.exact"));

  return instance;
}

async function removedAgainWith(instance: Instance): Promise<ReadonlyArray<string>> {
  const removal = () =>
    appliedUnderLease(instance, [{ id: PARTS.own.id, action: "delete" }], Date.now());
  const itemId = instance.database.count("select id as n from items where source = 'x'");
  const about = instance.database.rows(NameSchema, TABLES_ABOUT_AN_ITEM);
  const repeated: Array<string> = [];

  assert.ok(about.length > 0);

  for (const { name } of about) {
    plantedRow(instance, name, itemId);
    await removal();

    const again = await removal();

    if (!("removed" in again) || again.removed !== 0) repeated.push(`${name} is removed twice`);
  }

  return repeated;
}

describe("an X post that X reports gone", () => {
  it("has its words, author and pictures only in known places, and takes them and nothing else along", async (t) => {
    const instance = await readAndDigested(t);

    const places = await placesOf(instance, PART_NAMES);

    assert.deepEqual(
      { places, faults: await faultsOf(instance, PART_NAMES) },
      { places: PLACES, faults: [] },
    );
    assert.deepEqual(await removedAgainWith(instance), []);
  });

  it("leaves no copy of a post that the stored thread no longer holds", async (t) => {
    const instance = await readWithoutTheQuote(t);

    instance.database.exec("delete from thread_comments where source = 'x'");
    instance.database.exec(
      "update highlights set status = 'gone', start = null where comment_id is not null",
    );
    assert.deepEqual(await faultsOf(instance, ["quoted", "plain", "kept"]), []);
  });
});
