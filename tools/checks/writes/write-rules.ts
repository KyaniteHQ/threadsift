import { ClaimFindings } from "./claim-findings.ts";
import { ComparisonFindings } from "./comparison-findings.ts";
import { RevisionFindings } from "./revision-findings.ts";
import type { SourceModel } from "./source-model.ts";
import { SourceWrites } from "./source-writes.ts";
import { TestedFindings } from "./tested-findings.ts";
import { WriteFindings } from "./write-findings.ts";

function findersOf(source: SourceModel) {
  const writes = new SourceWrites(source);
  const conditions = new WriteFindings(writes);
  const revisions = new RevisionFindings(writes);
  const comparisons = new ComparisonFindings(writes);
  const claims = new ClaimFindings(writes, conditions, comparisons);

  return { writes, conditions, revisions, comparisons, claims };
}

function lostIn({
  conditions,
  claims,
  revisions,
}: ReturnType<typeof findersOf>): ReadonlyArray<string> {
  return [...conditions.all(), ...claims.all(), ...revisions.all()];
}

export function lostProtections(source: SourceModel): ReadonlyArray<string> {
  return lostIn(findersOf(source));
}

export function writeProblems(source: SourceModel): ReadonlyArray<string> {
  const finders = findersOf(source);
  const { writes, conditions, revisions, comparisons, claims } = finders;
  const tested = new TestedFindings(writes, conditions);
  const found = [...lostIn(finders), ...comparisons.all(), ...tested.all()];

  return [
    ...[...conditions.absent(), ...revisions.absent(), ...claims.absent()].map(
      (name) =>
        `check:writes no longer finds ${name}, so a rule of it would pass without looking; give the new name to tools/checks/writes/check-writes.ts and the modules it imports`,
    ),
    ...found,
  ];
}
