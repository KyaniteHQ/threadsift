import { setTimeout as delay } from "node:timers/promises";

import { codePointCount } from "../../src/core/contract/code-points.ts";
import { selectorAt } from "../../src/core/contract/highlight-anchor.ts";
import {
  ItemDetailResponseSchema,
  SavedItemResponseSchema,
} from "../../src/core/contract/item-route-wire.ts";
import { projectText } from "../../src/core/contract/text-projection.ts";
import type { Instance } from "./instance.ts";
import { ARTICLE_ITEMS, NOTES } from "./library-articles.ts";
import { REDDIT_ITEMS } from "./library-reddit.ts";
import { X_ITEMS } from "./library-x.ts";
import { picture } from "./pictures.ts";
import { PASTE_ORDER, saveEarlier, startedId, startReading } from "./saved-dates.ts";
import type { Ids, SeedItem } from "./seed-types.ts";
import { sequence } from "./sequence.ts";
import type { StubProvider } from "./stub-provider.ts";

const SEED_WAIT_MS = 120_000;

const POLL_MS = 100;

const LIBRARY: ReadonlyArray<SeedItem> = [...REDDIT_ITEMS, ...X_ITEMS, ...ARTICLE_ITEMS];

const ITEMS: ReadonlyArray<SeedItem> = PASTE_ORDER.flatMap((key) =>
  LIBRARY.filter((item) => item.key === key),
);

export async function itemDetail(instance: Readonly<Instance>, id: number) {
  return ItemDetailResponseSchema.parse(await instance.send("GET", `/api/items/${String(id)}`))
    .item;
}

export async function highlightPost(
  instance: Readonly<Instance>,
  item: Readonly<Awaited<ReturnType<typeof itemDetail>>>,
  passages: ReadonlyArray<string>,
): Promise<void> {
  const text = projectText(item.postText ?? "");

  await sequence(passages, async (exact) => {
    const start = codePointCount(text, text.indexOf(exact));

    await instance.send("POST", `/api/items/${String(item.id)}/highlights`, {
      target: { kind: "post" },
      revision: item.highlights.revisions.post,
      selector: { ...selectorAt(text, start, exact.length) },
    });
  });
}

export async function pasteAll(
  instance: Readonly<Instance>,
  items: ReadonlyArray<SeedItem>,
): Promise<Ids> {
  const ids: Record<string, number> = {};

  await sequence(items, async ({ key, url, content, page, digest, picture: named }) => {
    const art = named === undefined ? "" : `![${page?.title ?? ""}](${picture(named)})\n\n`;
    const body = {
      url,
      digest,
      content,
      page: page === undefined ? undefined : { ...page, markdown: art + page.markdown },
    };
    const saved = SavedItemResponseSchema.parse(await instance.send("POST", "/api/items", body));

    ids[key] = saved.item.id;
    await until(
      async () => {
        const item = await itemDetail(instance, saved.item.id);

        return item.status === "ready" && item.digest !== null;
      },
      Date.now() + SEED_WAIT_MS,
      `the published Digest for ${key}`,
    );
  });

  return ids;
}

async function until(done: () => Promise<boolean>, deadline: number, what: string): Promise<void> {
  if (await done()) return;
  if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
  await delay(POLL_MS);
  await until(done, deadline, what);
}

async function relatedPicked(instance: Readonly<Instance>, ids: Ids): Promise<boolean> {
  const id = ids["four-bay"];
  if (id === undefined) throw new Error("The Reader screenshot needs the four-bay Item.");

  const { related } = await itemDetail(instance, id);
  const expected = [ids["backups"], ids["ups"]];

  return (
    related.length === expected.length &&
    expected.every((expectedId) => related.some((pick) => pick.id === expectedId))
  );
}

export async function seedLibrary(
  instance: Readonly<Instance>,
  stub: Readonly<StubProvider>,
): Promise<Ids> {
  await instance.send("PUT", "/api/settings/ai", {
    provider: "openai-compatible",
    baseUrl: stub.baseUrl,
    model: "stub",
    key: "stub",
  });
  const ids = await pasteAll(instance, ITEMS);

  const started = startedId(ids);

  saveEarlier(instance, ids);
  const deadline = Date.now() + SEED_WAIT_MS;

  await sequence([...NOTES], async ([key, body]) => {
    await instance.send("PUT", `/api/items/${String(ids[key])}/note`, { body, revision: 0 });
  });
  await until(() => relatedPicked(instance, ids), deadline, "the Related Items");
  await startReading(instance, await itemDetail(instance, started));

  return ids;
}
