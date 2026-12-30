import { z } from "zod";

import { DigestFailureSchema } from "../../../core/contract/digest-failure.ts";
import {
  OPEN_WORK_FIELD,
  OpenOperationsSchema,
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../../../core/contract/open-work.ts";
import { DAY_MS } from "../../../core/contract/time-units.ts";
import { StatusIdSchema, XHandle, XNameSchema } from "../../../core/contract/x-wire.ts";
import { READING_PROGRESS_MAX, READING_PROGRESS_MIN } from "../../../core/schema/item-tables.ts";
import { isStoredPage, takesPage } from "../../item/core/captured-page.ts";

export const ITEM_CELLS = {
  digest_marker: DigestFailureSchema,
  reading_progress: z.number().int().min(READING_PROGRESS_MIN).max(READING_PROGRESS_MAX),
  resurfaced_on: z.number().int().multipleOf(DAY_MS),
  [OPEN_WORK_FIELD]: OpenOperationsSchema,
  [PENDING_PAGE_FIELD]: z.string().refine((stored) => isStoredPage(stored)),
  [PENDING_PAGE_ADDRESS_FIELD]: z.string().refine((address) => takesPage(address)),
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const X_AUTHOR_CELLS = {
  handle: XHandle,
  display_name: XNameSchema,
} as const satisfies Readonly<Record<string, z.ZodType>>;

export const DIGEST_X_POST_CELLS = {
  id: StatusIdSchema,
} as const satisfies Readonly<Record<string, z.ZodType>>;
