import { ComparisonFindings } from "./comparison-findings.ts";
import { RevisionFindings } from "./revision-findings.ts";
import type { SourceModel } from "./source-model.ts";
import { SourceWrites } from "./source-writes.ts";
import { WriteFindings } from "./write-findings.ts";

export function writeProblems(source: SourceModel): ReadonlyArray<string> {
  const writes = new SourceWrites(source);
  const conditions = new WriteFindings(writes);
  const revisions = new RevisionFindings(writes);
  const found = [...conditions.all(), ...revisions.all(), ...new ComparisonFindings(writes).all()];

  return [
    ...[...conditions.absent(), ...revisions.absent()].map(
      (name) =>
        `check:writes no longer finds ${name}, so a rule of it would pass without looking; give the new name to tools/check-writes.ts and the modules it imports`,
    ),
    ...found,
  ];
}
