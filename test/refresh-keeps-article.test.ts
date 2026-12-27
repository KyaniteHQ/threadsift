import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
import { z } from "zod";

import { runJob } from "../src/core/compose/jobs.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { atClock } from "./clock-fixtures.ts";
import { bytesOfKey } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";
import { outsideServer } from "./outside-server.ts";

const PASSAGE = "the passage that was kept";

const PICTURE = Uint8Array.fromBase64(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
);

const JobId = z.object({ id: z.number() });

let instance: Instance;

beforeAll(async () => {
  instance = await Instance.start();
  await instance.setUp();
});

afterAll(() => instance.close());

function page(title: string, body: string): Response {
  return new Response(`<!doctype html><title>${title}</title>${body}`, {
    headers: { "content-type": "text/html" },
  });
}

function article(extra = ""): Response {
  const filler = "<p>What the site itself says about its own subject.</p>".repeat(20);

  return page("The article", `<article><p>${textHolding(PASSAGE)}</p>${filler}${extra}</article>`);
}

async function refreshed(id: number, address: string, network: Instance["core"]["network"]) {
  const later = Date.now() + 2 * HOUR_MS;
  instance.database.exec(
    "insert into jobs (kind, item_id, address, state, attempts, next_attempt_at) values ('fetch', ?, ?, 'queued', 0, ?)",
    id,
    address,
    later,
  );
  const [job] = instance.database.rows(
    JobId,
    "select max(id) as id from jobs where item_id = ? and kind = 'fetch'",
    id,
  );

  await atClock(
    () => later,
    () => runJob({ ...instance.core, network }, job?.id ?? 0),
  );
  await instance.settledItem(id);

  return instance.detail(id);
}

it("keeps the article, its Highlight and the read mark when the site answers a sign-in page", async () => {
  let walled = false;
  const site = await outsideServer(() =>
    walled ? page("Sign in", "<p>Sign in to go on.</p>") : article(),
  );

  onTestFinished(() => site.stop());
  const address = "https://example.com/wall";
  const id = await paste(instance, "wall", { title: "Wall" });
  await refreshed(id, address, site.network);
  await keepPassage(instance, id, PASSAGE);
  instance.database.exec("update items set read_to_end = 1 where id = ?", id);
  const before = await instance.detail(id);

  walled = true;
  const after = await refreshed(id, address, site.network);

  expect(before).toMatchObject({ kind: "article", title: "The article" });
  expect(after).toMatchObject({
    status: "ready",
    fetch: "ok",
    kind: "article",
    title: before.title,
    postText: before.postText,
    readToEnd: true,
  });
  expect(after.highlights.items.map(({ status }) => status)).toEqual(["attached"]);
});

it("keeps a saved picture, its file and the read mark when the picture can't be loaded again", async () => {
  let picture = true;
  const site = await outsideServer((url) => {
    if (!url.endsWith(".png")) {
      return article('<p>See <img src="https://example.com/p.png" alt="pic"> in this text.</p>');
    }

    return picture
      ? new Response(PICTURE, { headers: { "content-type": "image/png" } })
      : new Response("no", { status: 503 });
  });

  onTestFinished(() => site.stop());
  const address = "https://example.com/picture";
  const id = await paste(instance, "picture", { title: "Picture" });
  await refreshed(id, address, site.network);
  instance.database.exec("update items set read_to_end = 1 where id = ?", id);
  const before = await instance.detail(id);

  picture = false;
  const after = await refreshed(id, address, site.network);

  const [key] = instance.database.rows(
    z.object({ file_key: z.string() }),
    "select file_key from media where item_id = ?",
    id,
  );

  expect(before.postText).toContain("/api/files/");
  expect(after).toMatchObject({ postText: before.postText, readToEnd: true });
  expect((await bytesOfKey(instance, key?.file_key ?? "")).length).toBeGreaterThan(0);
});
