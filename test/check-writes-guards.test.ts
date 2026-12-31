import { describe, expect, it } from "vitest";

import { ClaimFindings } from "../tools/checks/writes/claim-findings.ts";
import { ComparisonFindings } from "../tools/checks/writes/comparison-findings.ts";
import { RevisionFindings } from "../tools/checks/writes/revision-findings.ts";
import { SourceModel, childrenOf, lineOf, textOf } from "../tools/checks/writes/source-model.ts";
import type { Placed } from "../tools/checks/writes/source-model.ts";
import { SourceWrites, step } from "../tools/checks/writes/source-writes.ts";
import { WriteFindings } from "../tools/checks/writes/write-findings.ts";
import { textsAt } from "../tools/repository.ts";

const TEXTS = textsAt("src/**/*.ts");

const MODEL = new SourceModel(TEXTS);

const WRITES = new SourceWrites(MODEL);

const FINDINGS = new WriteFindings(WRITES);

const CALLS = MODEL.nodesOf("CallExpression");

const TOO_FEW = 2;

interface Loss {
  readonly at: Placed;
  readonly left: string;
  readonly problem: string;
  readonly seenAt: ReadonlyArray<Placed>;
}

function nameOf({ at }: Loss): string {
  return `${lineOf(at)} ${textOf(at)}`;
}

function overlaps(one: Loss, other: Loss): boolean {
  return (
    one.at.module === other.at.module &&
    one.at.node.start < other.at.node.end &&
    other.at.node.start < one.at.node.end
  );
}

function withLosses(losses: ReadonlyArray<Loss>): ReadonlyArray<string> {
  const texts = new Map(TEXTS);

  for (const { at, left } of losses.toSorted(
    (one, other) => other.at.node.start - one.at.node.start,
  )) {
    const { path } = at.module;
    const text = texts.get(path) ?? "";
    const lines = "\n".repeat(textOf(at).split("\n").length - left.split("\n").length);

    texts.set(path, text.slice(0, at.node.start) + left + lines + text.slice(at.node.end));
  }

  const writes = new SourceWrites(new SourceModel(texts));
  const conditions = new WriteFindings(writes);

  return [
    ...conditions.all(),
    ...new ClaimFindings(writes, conditions, new ComparisonFindings(writes)).all(),
    ...new RevisionFindings(writes).all(),
  ];
}

function unseen(losses: ReadonlyArray<Loss>): ReadonlyArray<string> {
  const first: Array<Loss> = [];
  const later: Array<Loss> = [];

  for (const loss of losses) {
    (first.some((other) => overlaps(loss, other)) ? later : first).push(loss);
  }

  const problems = withLosses(first);
  const missed = first.filter(
    ({ seenAt, problem }) =>
      !seenAt.some((at) =>
        problems.some((each) => each.startsWith(`${lineOf(at)}: `) && each.includes(problem)),
      ),
  );

  const rest = [...missed, ...later];

  return rest.length < losses.length && rest.length > 0
    ? unseen(rest)
    : rest.map((loss) => nameOf(loss));
}

function eachOnce(losses: ReadonlyArray<Loss>): ReadonlyArray<Loss> {
  return Array.from(Map.groupBy(losses, ({ at }) => at.node).values()).flatMap((same) => {
    const seenAt = same.flatMap((loss) => loss.seenAt);

    return same.slice(0, 1).map(({ at, left, problem }) => ({ at, left, problem, seenAt }));
  });
}

function namesParameter({ module, node }: Placed): boolean {
  return (
    MODEL.named(module, node)?.kind === "parameter" ||
    childrenOf(node).some((child) => namesParameter({ module, node: child }))
  );
}

function guards(): ReadonlyArray<Loss> {
  const doors = new Set(
    CALLS.filter((call) => WRITES.batchOf(call.module, call.node) !== null).map(
      ({ module, node }) =>
        node.type === "CallExpression" ? MODEL.functionOf(module, node.callee)?.node : undefined,
    ),
  );

  return CALLS.flatMap((call) =>
    (WRITES.batchOf(call.module, call.node)?.guards ?? [])
      .filter((guard) => childrenOf(call.node).includes(guard.node))
      .filter(
        (guard) =>
          !namesParameter(guard) || !doors.has(MODEL.functionAround(call.node) ?? undefined),
      )
      .map((at) => ({ at, left: "sql`1`", problem: "always holds", seenAt: [call] })),
  );
}

function conditionsPastTheKey(): ReadonlyArray<Loss> {
  return Array.from(FINDINGS.run()).flatMap(({ module, node, write, guards: held }) => {
    const condition = step(write, "where");
    const [key] = write.table?.keys[0] ?? [];
    const [table] = write.node.arguments;

    if (condition === null || key === undefined || table === undefined || write.excused) return [];

    const at = { module: condition.module, node: condition.value };
    const isLast = held.every((guard) => WRITES.isHeldBy("restores", guard));

    return isLast && !FINDINGS.namesOnlyKey(at, write.through)
      ? [
          {
            at,
            left: `eq(${textOf({ module: write.module, node: table })}.${key}, 1)`,
            problem: "",
            seenAt: [{ module, node }, write],
          },
        ]
      : [];
  });
}

function raisedRevisions(): ReadonlyArray<Loss> {
  return CALLS.flatMap(({ module, node }) => {
    const write = WRITES.writeOf(module, node);
    const changed = write === null ? null : WRITES.changedColumns(write);

    if (write?.table?.columns.has("revision") !== true) return [];

    return (changed?.columns ?? [])
      .filter((column) => column.name === "revision" && WRITES.isRaised(column))
      .flatMap(({ value }) => (value === null ? [] : MODEL.sourcesOf(value)))
      .map((at) => ({
        at,
        left: textOf(at).replace(/\s*\+\s*1\b/u, ""),
        problem: "revision",
        seenAt: [write],
      }));
  });
}

function holds(): ReadonlyArray<Loss> {
  return CALLS.flatMap((call) => {
    const batch = WRITES.batchOf(call.module, call.node);
    const [list, ...others] = batch?.statements ?? [];

    if (batch === null || list === undefined || others.length > 0) return [];

    const written = WRITES.elementsOf({ module: call.module, node: list }).writes;
    const isHeld = batch.guards.some((guard) => WRITES.asksAny(["restores"], guard));

    return isHeld && FINDINGS.withoutOwnHold(written).some((write) => FINDINGS.needsHold(write))
      ? [
          {
            at: call,
            left: `db.batch(${textOf({ module: call.module, node: list })})`,
            problem: "a Restore is filling",
            seenAt: [call],
          },
        ]
      : [];
  });
}

describe("check:writes on the writers of this repository", () => {
  it("reports every writer that loses its protection", () => {
    const losses = [guards, raisedRevisions, holds, conditionsPastTheKey].map((find) => {
      const found = eachOnce(find());

      expect(found.length).toBeGreaterThan(TOO_FEW);

      return found;
    });

    expect(unseen(losses.flat())).toEqual([]);
  });
});
