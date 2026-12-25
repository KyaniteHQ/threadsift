import { z } from "zod";

import { codePointCount } from "../../../core/contract/code-points.ts";
import { DigestFailureSchema } from "../../../core/contract/digest-failure.ts";
import { ArticleWordsSchema, ReadingProgressSchema } from "../../../core/contract/item-wire.ts";
import {
  OPEN_WORK_FIELD,
  OpenOperationsSchema,
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../../../core/contract/open-work.ts";
import { ResurfacedOnSchema } from "../../../core/contract/shelf-contract.ts";
import { StatusIdSchema, XHandle, X_NAME_MAX } from "../../../core/contract/x-wire.ts";
import { isStoredPage, takesPage } from "../../../core/kernel/captured-page.ts";

export const ITEM_CELLS = {
  article_words: ArticleWordsSchema,
  digest_marker: DigestFailureSchema,
  reading_progress: ReadingProgressSchema,
  resurfaced_on: ResurfacedOnSchema,
  [OPEN_WORK_FIELD]: OpenOperationsSchema,
  [PENDING_PAGE_FIELD]: z.string().refine((stored) => isStoredPage(stored)),
  [PENDING_PAGE_ADDRESS_FIELD]: z.string().refine((address) => takesPage(address)),
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const X_AUTHOR_CELLS = {
  handle: XHandle,
  display_name: z.string().refine((text) => codePointCount(text) <= X_NAME_MAX),
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const DIGEST_X_POST_CELLS = {
  id: StatusIdSchema,
} as const satisfies Readonly<Record<string, z.ZodType>>;
