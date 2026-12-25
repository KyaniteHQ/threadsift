import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { DigestFailure } from "../../../core/contract/digest-failure.ts";
import { INTAKE_JOB_KINDS } from "../../../core/contract/job-contract.ts";
import type { JobKind } from "../../../core/contract/job-contract.ts";
import { OPEN_WORK_FIELD, PENDING_PAGE_FIELD } from "../../../core/contract/open-work.ts";

export type Extract = (column: string) => SQL;

export type Rewrite = (get: Extract) => SQL;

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
  return (get) =>
    sql`case when (${get(column)} is null or ${get(column)} in (${sql.join(
      replaced.map((failure) => sql`${failure}`),
      sql`, `,
    )})) and (${interrupted(get, kinds)}) then ${written} else ${get(column)} end`;
}

export const AI_TASK_REWRITES = {
  inputs: () => sql`''`,
} satisfies Readonly<Record<string, Rewrite>>;

export const ITEM_REWRITES = {
  reason: failedWhen("reason", INTAKE_JOB_KINDS, "gave-up"),
  digest_marker: failedWhen("digest_marker", ["digest"], "interrupted", ["key-refused"]),
} satisfies Readonly<Record<string, Rewrite>>;
