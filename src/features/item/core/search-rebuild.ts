import { not } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { z } from "zod";

import type { DigestWords } from "../../../core/contract/digest-schema.ts";
import { NameListSchema } from "../../../core/contract/item-wire.ts";
import { hasAheadDigest } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { items } from "../../../core/schema/schema.ts";
import { rebuiltHighlightParts } from "./search-highlights.ts";
import type { HighlightText } from "./search-highlights.ts";
import { PART_GROUPS } from "./search-part-groups.ts";
import {
  hasDigestToIndex,
  keyPointsBody,
  ownPartWrites,
  replacing,
  repositoryBody,
} from "./search.ts";
import type { OwnBody } from "./search.ts";

const ExtrasSchema = z.tuple([z.number(), z.number(), z.number(), z.string().nullable()]);

const RepositorySchema = z.tuple([z.string().nullable(), NameListSchema]);

const { highlights: _highlights, ...TEXT_GROUPS } = PART_GROUPS;

const TEXT_KINDS = [...new Set(Object.values(TEXT_GROUPS).flat())];

export interface RebuiltParts {
  readonly itemId: number;
  readonly title: string | null;
  readonly postText: string | null;
  readonly digest: DigestWords | null;
  readonly tagNames: ReadonlyArray<string>;
  readonly repository: string | null;
  readonly extras: string;
  readonly comments: ReadonlyArray<string>;
  readonly highlights: ReadonlyArray<Readonly<HighlightText>>;
}

function repositoryOf({ repository }: Readonly<RebuiltParts>): string | null {
  if (repository === null) return null;

  const [description, topics] = RepositorySchema.parse(JSON.parse(repository));

  return repositoryBody({ description, topics });
}

function noteOf({ extras }: Readonly<RebuiltParts>): string | null {
  const [, , , note] = ExtrasSchema.parse(JSON.parse(extras));

  return note;
}

function tagsOf({ tagNames }: Readonly<RebuiltParts>): string | null {
  return tagNames.length === 0 ? null : tagNames.join("\n");
}

export function rebuiltPartWrites(
  db: Database,
  rebuilt: ReadonlyArray<Readonly<RebuiltParts>>,
): ReadonlyArray<BatchItem<"sqlite">> {
  if (rebuilt.length === 0) return [];

  const scope = among(
    items.id,
    rebuilt.map(({ itemId }) => itemId),
  );
  const bodiesOf = (
    bodyOf: (parts: Readonly<RebuiltParts>) => string | null | undefined,
  ): ReadonlyArray<OwnBody> =>
    rebuilt.flatMap((parts) => {
      const body = bodyOf(parts) ?? null;

      return body === null ? [] : [{ itemId: parts.itemId, body }];
    });
  const hasDigest = hasDigestToIndex();

  return [
    replacing(db, scope, TEXT_KINDS),
    ...ownPartWrites(
      db,
      "title",
      bodiesOf(({ title }) => title),
    ),
    ...ownPartWrites(
      db,
      "post-text",
      bodiesOf(({ postText }) => postText),
    ),
    ...ownPartWrites(
      db,
      "digest-title",
      bodiesOf(({ digest }) => digest?.title),
      hasDigest,
    ),
    ...ownPartWrites(
      db,
      "key-points",
      bodiesOf(({ digest }) => (digest === null ? null : keyPointsBody(digest))),
      hasDigest,
    ),
    ...ownPartWrites(db, "tags", bodiesOf(tagsOf), not(hasAheadDigest(items.id))),
    ...ownPartWrites(
      db,
      "comment",
      rebuilt.flatMap(({ itemId, comments }) => comments.map((body) => ({ itemId, body }))),
    ),
    ...ownPartWrites(db, "repository", bodiesOf(repositoryOf)),
    ...ownPartWrites(db, "note", bodiesOf(noteOf)),
    ...rebuiltHighlightParts(
      db,
      scope,
      rebuilt.flatMap(({ highlights }) => highlights),
    ),
  ];
}
