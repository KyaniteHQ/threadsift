import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { DigestFailure } from "../../../core/contract/digest-failure.ts";
import { INTAKE_JOB_KINDS } from "../../../core/contract/job-contract.ts";
import type { JobKind } from "../../../core/contract/job-contract.ts";
import { OPEN_WORK_FIELD, PENDING_PAGE_FIELD } from "../../../core/contract/open-work.ts";
import type { Row } from "./restore-lines.ts";

export type Extract = (column: string) => SQL;

export interface Rewrite {
  readonly expression: (get: Extract) => SQL;
  readonly value: (row: Row) => string | null;
}

function interrupted(get: Extract, kinds: ReadonlyArray<JobKind>): SQL {
  const held = sql`',' || coalesce(${get(OPEN_WORK_FIELD)}, '') || ','`;

  return sql.join(
    [
      ...kinds.map((kind) => sql`instr(${held}, ${`,${kind},`}) > 0`),
      ...(kinds.includes("fetch") ? [sql`${get(PENDING_PAGE_FIELD)} is not null`] : []),
    ],
    sql` or `,
  );
}

function failedWhen(
  column: string,
  kinds: ReadonlyArray<JobKind>,
  written: DigestFailure,
  replaced: ReadonlyArray<DigestFailure> = [],
): Rewrite {
  return {
    value: (row) => {
      const current = row[column];
      const value = typeof current === "string" ? current : null;
      if (value !== null && !replaced.some((failure) => failure === value)) return value;
      const open = row[OPEN_WORK_FIELD];
      const operations = typeof open === "string" ? open.split(",") : [];
      const pending = kinds.includes("fetch") && typeof row[PENDING_PAGE_FIELD] === "string";
      return pending || kinds.some((kind) => operations.includes(kind)) ? written : value;
    },
    expression: (get) =>
      sql`case when (${get(column)} is null or ${get(column)} in (${sql.join(
        replaced.map((failure) => sql`${failure}`),
        sql`, `,
      )})) and (${interrupted(get, kinds)}) then ${written} else ${get(column)} end`,
  };
}

export const ITEM_REWRITES = {
  reason: failedWhen("reason", INTAKE_JOB_KINDS, "gave-up"),
  digest_marker: failedWhen("digest_marker", ["digest"], "interrupted", ["key-refused"]),
} satisfies Readonly<Record<string, Rewrite>>;
