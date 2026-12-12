import { z } from "zod";

import { ITEM_JOB_KINDS } from "./job-contract.ts";

export const OPEN_WORK_FIELD = "open_work";

export const PENDING_DIGEST_FIELD = "pending_digest";

export const PENDING_PAGE_FIELD = "pending_page";

export const PENDING_PAGE_ADDRESS_FIELD = "pending_page_address";

export const OPEN_WORK_FIELDS = [
  OPEN_WORK_FIELD,
  PENDING_DIGEST_FIELD,
  PENDING_PAGE_FIELD,
  PENDING_PAGE_ADDRESS_FIELD,
] as const;

const OPERATION_SEPARATOR = ",";

export const OpenOperationsSchema = z
  .string()
  .transform((cell) => cell.split(OPERATION_SEPARATOR))
  .pipe(
    z
      .array(z.enum(ITEM_JOB_KINDS))
      .min(1)
      .refine((operations) => new Set(operations).size === operations.length),
  );

export function openOperationsCell(operations: string): string {
  return [...new Set(operations.split(OPERATION_SEPARATOR))].toSorted().join(OPERATION_SEPARATOR);
}
