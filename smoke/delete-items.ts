import type { Page } from "@playwright/test";

import { ADDRESS_TAG, FIRST, digestHeld } from "./address-items.ts";
import type { AddressItems } from "./address-items.ts";
import { relatedItem, runOnDatabase, savedItem, savedTopicItem } from "./saved-item.ts";

const REASON = "One of the two says the opposite.";

const digestOf = (id: number): string => `(select id from digests where item_id = ${String(id)})`;

export async function disagreeing(
  page: Page,
  { first, second }: AddressItems,
  twice: number,
): Promise<void> {
  const now = String(Date.now());

  await digestHeld(page, twice);

  await relatedItem(second, first, "The first page comes before the second.");
  await runOnDatabase(
    `insert into proposals (kind, reason, state, created_at) values ('items-disagree', '${REASON}', 'open', ${now}); insert into items_disagree_proposals (proposal_id, kind, from_item_id, into_item_id, from_digest, into_digest) values ((select max(id) from proposals), 'items-disagree', ${String(first)}, ${String(second)}, ${digestOf(first)}, ${digestOf(second)}); insert into disagreement_pins (low_item_id, high_item_id, low_digest, high_digest, reason, created_at) values (${String(first)}, ${String(twice)}, ${digestOf(first)}, ${digestOf(twice)}, '${REASON}', ${now})`,
  );
}

const SENTENCE = "A page that its owner deletes again.";

const TEXT = Array.from({ length: 24 }, () => SENTENCE).join(" ");

export const DELETED_ALONE = "/?view=all&q=deleted";

const pageOf = (slug: string) => ({
  url: `https://delete.invalid/${slug}`,
  title: `Deleted page ${slug}`,
});

export type DeletedPage = Readonly<{ id: number; title: string; url: string }>;

async function savedPage(page: Page, slug: string): Promise<DeletedPage> {
  const { url, title } = pageOf(slug);

  return {
    id: await savedItem(page.request, { url, page: { markdown: TEXT, title } }),
    title,
    url,
  };
}

async function savedTwice(page: Page): Promise<DeletedPage> {
  const { url, title } = pageOf("twice");
  const topic = { link: url, name: FIRST.name, itemTitle: title, summary: SENTENCE };

  return {
    id: await savedTopicItem(page.request, topic, TEXT, { tag: ADDRESS_TAG, keyPoint: SENTENCE }),
    title,
    url,
  };
}

export async function deletedPages(page: Page) {
  const [unauthorized, missing, replaced, pasted, twice] = await Promise.all([
    savedPage(page, "unauthorized"),
    savedPage(page, "missing"),
    savedPage(page, "replaced"),
    savedPage(page, "pasted"),
    savedTwice(page),
  ]);

  return { unauthorized, missing, replaced, pasted, twice };
}

export type DeletedPages = Awaited<ReturnType<typeof deletedPages>>;
