import { z } from "zod";

import {
  ArticleWordsSchema,
  DigestFailureSchema,
  ReadingProgressSchema,
} from "../contract/item-wire.ts";
import {
  OPEN_WORK_FIELD,
  OpenOperationsSchema,
  PENDING_DIGEST_FIELD,
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../contract/open-work.ts";
import { ResurfacedOnSchema } from "../contract/today-contract.ts";
import { isStoredPage, takesPage } from "./captured-page.ts";
import { isReadableDigest, readStoredDigest } from "./digest-stored.ts";

export const ITEM_CELLS = {
  article_words: ArticleWordsSchema,
  digest_failure: DigestFailureSchema,
  reading_progress: ReadingProgressSchema,
  resurfaced_on: ResurfacedOnSchema,
  [OPEN_WORK_FIELD]: OpenOperationsSchema,
  [PENDING_DIGEST_FIELD]: z.string().refine((stored) => isReadableDigest(readStoredDigest(stored))),
  [PENDING_PAGE_FIELD]: z.string().refine((stored) => isStoredPage(stored)),
  [PENDING_PAGE_ADDRESS_FIELD]: z.string().refine((address) => takesPage(address)),
} as const satisfies Readonly<Record<string, z.ZodType>>;
