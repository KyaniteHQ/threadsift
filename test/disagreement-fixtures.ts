import { z } from "zod";

import { DigestIdSchema } from "../src/core/contract/digest-schema.ts";
import type { DigestId } from "../src/core/contract/digest-schema.ts";
import type { ProposalState } from "../src/core/contract/proposal-contract.ts";
import type { Instance } from "./instance.ts";
import { pasteInOrder } from "./library-fixtures.ts";
import { seedProposal } from "./proposal-seed.ts";

interface Seeded {
  readonly id: number;
  readonly topic: number | null;
  readonly token?: number;
  readonly savedAt?: number;
  readonly title?: string;
  readonly summary?: string;
}

const quoted = (text: string): string => text.replaceAll("'", "''");

export function seedTopics(instance: Instance, names: Readonly<Record<number, string>>): void {
  for (const [id, name] of Object.entries(names)) {
    instance.database.exec(
      "insert into topics (id, key, name) values (?, ?, ?)",
      Number(id),
      name.toLowerCase(),
      name,
    );
  }
}

export function seedDigested(instance: Instance, seeds: ReadonlyArray<Readonly<Seeded>>): void {
  instance.database.script(
    seeds
      .map(
        ({
          id,
          topic,
          token = id,
          savedAt = id,
          title = `Title ${String(id)}`,
          summary = `Summary ${String(id)}.`,
        }) => `
          insert into items (id, source, kind, normalized_url, original_url, saved_at, topic_id)
            values (${String(id)}, 'other', 'link', 'https://example.com/${String(id)}', 'https://example.com/${String(id)}', ${String(savedAt)}, ${topic === null ? "null" : String(topic)});
          insert into digests (id, item_id, title, summary, key_points, generation, created_at)
            values (${String(token)}, ${String(id)}, '${quoted(title)}', '${quoted(summary)}', '["K"]', 0, ${String(savedAt)});`,
      )
      .join("\n"),
  );
}

const tokenOf = (instance: Instance, itemId: number): DigestId => {
  const [row] = instance.database.rows(
    z.object({ id: DigestIdSchema }),
    "select id from digests where item_id = ?",
    itemId,
  );

  if (row === undefined) throw new Error(`Item ${String(itemId)} has no Digest`);

  return row.id;
};

export function proposeDisagreement(
  instance: Instance,
  [first, second]: readonly [number, number],
  state: ProposalState = "open",
): number {
  return seedProposal(
    instance,
    "items-disagree",
    {
      fromItemId: first,
      intoItemId: second,
      fromDigest: tokenOf(instance, first),
      intoDigest: tokenOf(instance, second),
    },
    { reason: "They give opposite advice.", state },
  );
}

export const disagreementRows = (instance: Instance) =>
  instance.database.rows(
    z.object({
      id: z.number(),
      from_item_id: z.number(),
      into_item_id: z.number(),
      from_digest: z.number(),
      into_digest: z.number(),
      state: z.string(),
      reason: z.string().nullable(),
    }),
    "select id, from_item_id, into_item_id, from_digest, into_digest, state, reason from proposals join items_disagree_proposals on proposal_id = id order by id",
  );

interface Pasted {
  readonly topic: string;
  readonly title?: string;
  readonly summary?: string;
  readonly noDigest?: boolean;
}

export function pasteItems(
  instance: Instance,
  specs: ReadonlyArray<Readonly<Pasted>>,
): Promise<ReadonlyArray<number>> {
  return pasteInOrder(
    instance,
    specs.map((spec, at) => [
      `disagree/${String(at)}`,
      {
        title: spec.title ?? `Title ${String(at + 1)}`,
        topic: spec.topic,
        summary: spec.summary ?? `Summary ${String(at + 1)}.`,
        noDigest: spec.noDigest === true,
        url: `https://example.com/disagree/${String(at)}`,
      },
    ]),
  );
}
