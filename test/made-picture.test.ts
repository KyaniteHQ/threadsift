import assert from "node:assert/strict";

import { it } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { digestReplaced } from "../src/core/digest-state/digest-stored.ts";
import type { PictureRun } from "../src/core/kernel/ai-runtime.ts";
import { libraryRenamed } from "../src/core/library-hold/library-identity.ts";
import { makeOwedPicture } from "../src/features/item/core/made-picture.ts";
import { claims } from "./claim-fixtures.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import type { Instance } from "./instance.ts";
import { deleteItem, paste } from "./library-fixtures.ts";
import { ARTICLE, published } from "./reading-fixtures.ts";
import { holdLibrary, whileHeld } from "./restore-fixtures.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";
import { storedPhoto } from "./x-picture-fixtures.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { thread } from "./x-thread-fixtures.ts";

const WEBP = new TextEncoder().encode("a made picture");
const MADE: PictureRun = { kind: "made", webp: WEBP };
const OWN = "https://example.com/own.png";

const PHOTO = {
  role: "photo",
  sourceUrl: OWN,
  position: 0,
  alt: "",
  width: null,
  height: null,
  outcome: "stored",
  fileKey: "items/1/img-9-0-0.png",
  contentType: "image/png",
  size: 1,
} as const;

const TextSchema = z.object({ value: z.string() });

const picturesOf = (instance: Instance, itemId: number) =>
  instance.database
    .rows(
      TextSchema,
      "select source_url || ' ' || outcome as value from media where item_id = ? order by position",
      itemId,
    )
    .map(({ value }) => value);

async function assertServed(instance: Instance, itemId: number) {
  const [stored] = instance.database.rows(
    TextSchema,
    "select file_key as value from media where item_id = ?",
    itemId,
  );
  const served = await instance.request(`/api/files/${stored?.value ?? ""}`);

  assert.equal(served.headers.get("content-type"), "image/webp");
  assert.deepEqual(new Uint8Array(await served.arrayBuffer()), WEBP);
}

async function pictureRound(
  { core }: Instance,
  {
    at = Date.now(),
    run = MADE,
    meanwhile = () => Promise.resolve(),
  }: { at?: number; run?: PictureRun; meanwhile?: () => Promise<void> } = {},
) {
  const requests: Array<string> = [];

  const pictures = async (request: string) => {
    requests.push(request);
    await meanwhile();

    return run;
  };

  await makeOwedPicture({ ...core, ai: { ...core.ai, pictures } }, at);

  return requests;
}

const digested = (instance: Instance, slug = "owed") =>
  paste(instance, slug, {
    title: `The idea of ${slug}`,
    tags: ["gardens"],
    postText: "Private words.",
  });

const withMade = async (t: TestContext) => {
  const instance = await fresh(t);
  const itemId = await digested(instance);

  await pictureRound(instance);
  assert.deepEqual(picturesOf(instance, itemId), ["made:codex stored"]);

  return { instance, itemId };
};

it("makes one picture an hour, only for Items whose Digest is ready and that have no picture", async (t) => {
  const instance = await fresh(t);
  const now = Date.now();

  await paste(instance, "undigested", { title: "Undigested", noDigest: true });

  const pictured = await digested(instance, "pictured");
  const waiting = await digested(instance, "waiting");

  await storedPhoto(instance, pictured, `items/${String(pictured)}/img-1-0-0.png`);
  instance.database.exec(
    "insert into jobs (id, kind, item_id, address, state, next_attempt_at, attempts, stale_requeues) values (900, 'fetch', ?, 'https://example.com/w', 'queued', 9000000000000, 0, 0)",
    waiting,
  );
  assert.deepEqual(await pictureRound(instance, { at: now }), []);
  assert.deepEqual(claims(instance, "picture"), []);

  const owed = [await digested(instance, "first"), await digested(instance, "second")];

  assert.deepEqual(await whileHeld(instance, () => pictureRound(instance, { at: now })), []);

  const [request, ...more] = await pictureRound(instance, { at: now });

  assert.deepEqual(more, []);
  assert.match(request ?? "", /\{"title":"The idea of (?:first|second)","tags":\["gardens"\]\}$/u);
  assert.doesNotMatch(request ?? "", /Private|example\.com/u);
  assert.deepEqual(await pictureRound(instance, { at: now + HOUR_MS - 1 }), []);
  assert.equal((await pictureRound(instance, { at: now + HOUR_MS })).length, 1);
  assert.deepEqual(await pictureRound(instance, { at: now + 2 * HOUR_MS }), []);

  await Promise.all(owed.map((itemId) => assertServed(instance, itemId)));
});

const anotherDigest = async ({ core: { db } }: Instance, itemId: number) => {
  await db.batch(
    digestReplaced(db, { itemId, title: "Another", keyPoints: ["x"], generation: 0, createdAt: 1 }),
  );
};

interface Interrupted {
  readonly name: string;
  readonly meanwhile: (instance: Instance, itemId: number) => Promise<void>;
  readonly left: ReadonlyArray<string>;
}

it.for<Interrupted>([
  { name: "the Item is deleted", meanwhile: deleteItem, left: [] },
  {
    name: "the Item gets another Digest",
    meanwhile: (instance, itemId) => anotherDigest(instance, itemId),
    left: [],
  },
  {
    name: "a photo of its own arrives",
    meanwhile: (instance, itemId) => storedPhoto(instance, itemId, "items/1/a.png"),
    left: ["https://pbs.twimg.com/media/quoted.png stored"],
  },
  {
    name: "another library takes its place",
    meanwhile: async (instance) => {
      await libraryRenamed(instance.core.db);
    },
    left: [],
  },
  {
    name: "a Restore takes the library",
    meanwhile: (instance) => {
      holdLibrary(instance, "running", null);

      return Promise.resolve();
    },
    left: [],
  },
])("stores no picture when $name while Codex draws", async ({ meanwhile, left }, t) => {
  const instance = await fresh(t);
  const itemId = await digested(instance);

  await pictureRound(instance, {
    meanwhile: () => meanwhile(instance, itemId),
  });
  assert.deepEqual(picturesOf(instance, itemId), left);
});

it("asks again after a run that did not happen, and never after one that gave no picture", async (t) => {
  const instance = await fresh(t);
  const itemId = await digested(instance);
  const now = Date.now();

  await pictureRound(instance, { at: now, run: { kind: "not-run" } });
  assert.deepEqual(picturesOf(instance, itemId), []);
  await pictureRound(instance, { at: now + HOUR_MS, run: { kind: "no-picture" } });
  assert.deepEqual(picturesOf(instance, itemId), ["made:codex failed"]);
  assert.deepEqual(await pictureRound(instance, { at: now + 2 * HOUR_MS }), []);
  await published(instance, itemId, ARTICLE);
  assert.deepEqual(picturesOf(instance, itemId), []);
});

it("keeps a made picture until a fetch stores a photo of the Item's own", async (t) => {
  const { instance, itemId } = await withMade(t);

  await published(instance, itemId, ARTICLE, null, [
    { ...PHOTO, outcome: "failed", fileKey: null, contentType: null, size: null },
  ]);
  assert.deepEqual(picturesOf(instance, itemId), [`${OWN} failed`, "made:codex stored"]);
  await published(instance, itemId, ARTICLE, null, [PHOTO]);
  assert.deepEqual(picturesOf(instance, itemId), [`${OWN} stored`]);
});

it("keeps a made picture, and no fetched photo, when the thread of its Item is sent again", async (t) => {
  const instance = await fresh(t);
  const id = "1000000000000000311";
  const { saved } = xClient(instance);
  const body = { url: `https://x.com/someone/status/${id}`, digest: DIGEST };
  const sent = (text: string) =>
    saved({ ...body, content: JSON.stringify(thread([], { id, text })) });
  const { id: itemId } = await sent("The first words.");

  await instance.settledItem(itemId);
  await pictureRound(instance);
  instance.database.exec(
    "insert into media (item_id, role, source_url, position, outcome, alt, file_key, content_type, size) values (?1, 'photo', ?2, 0, 'failed', '', null, null, null), (?1, 'photo', ?2 || '?2', 1, 'stored', '', 'items/1/a.png', 'image/png', 1)",
    itemId,
    OWN,
  );
  assert.equal(picturesOf(instance, itemId).length, 3);
  await sent("Other words.");
  assert.deepEqual(picturesOf(instance, itemId), ["made:codex stored"]);
});

it("brings a made picture back from an Export", async (t) => {
  const { instance, itemId } = await withMade(t);
  const target = await fresh(t);

  await restoredVersion(target, await exportedZip(instance));
  assert.deepEqual(picturesOf(target, itemId), ["made:codex stored"]);
  await assertServed(target, itemId);
});
