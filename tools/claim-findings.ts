import type { ComparisonFindings } from "./comparison-findings.ts";
import { childrenOf, memberName, namesBound, textOf } from "./source-model.ts";
import type { Node, Placed } from "./source-model.ts";
import { finding, step } from "./source-writes.ts";
import type { SourceWrites, Through, Write } from "./source-writes.ts";
import { JOB_CLAIM, NAMES_CLAIM } from "./write-findings.ts";
import type { WriteFindings } from "./write-findings.ts";

const READ_EARLIER = /\b(?:previous|expected)\w*\b/u;

const HANDED_CLAIM = /:.*(?:Claim|Lease)\w*\b|\bsessionId\b/su;

const FENCE = /\.(?:attempt|revision|claim|lease)\w*$/iu;

const CLAIM_PART = /(?:attempt|revision|claim|lease|job|holder)/iu;

function uses(node: Node, names: ReadonlySet<string>): boolean {
  if (
    node.type === "MemberExpression" &&
    node.object.type === "Identifier" &&
    names.has(node.object.name)
  ) {
    return CLAIM_PART.test(memberName(node) ?? "");
  }

  return (
    (node.type === "Identifier" && names.has(node.name)) ||
    childrenOf(node).some((child) => uses(child, names))
  );
}

export class ClaimFindings {
  private readonly writes: SourceWrites;
  private readonly conditions: WriteFindings;
  private readonly fences: ReadonlySet<string>;

  constructor(writes: SourceWrites, conditions: WriteFindings, comparisons: ComparisonFindings) {
    this.writes = writes;
    this.conditions = conditions;
    this.fences = new Set([...comparisons.fences()].filter((name) => FENCE.test(name)));
  }

  absent(): ReadonlyArray<string> {
    return this.fences.size === 0 ? ["a comparison with the number of a claim"] : [];
  }

  all(): ReadonlyArray<string> {
    const found = new Set<string>();

    for (const { module, node, write, guards } of this.conditions.run()) {
      const at = { module, node };
      const problem =
        this.forgottenRow(at, write, guards) ??
        (this.leavesClaim(at, write, guards)
          ? finding(
              at,
              "this function is handed a claim or a session, and its write asks nobody whether that claim or session still holds; run it through guardedBatch with that condition",
            )
          : null);
      const condition = step(write, "where");

      if (problem !== null) found.add(problem);

      if (
        condition !== null &&
        !write.excused &&
        this.forgetsEarlierRead(write) &&
        this.conditions.namesOnlyKey(
          { module: condition.module, node: condition.value },
          write.through,
        )
      ) {
        found.add(
          finding(
            write,
            `the caller says what it read earlier, and this ${write.operation} of ${write.table?.variable ?? ""} names only the row, so it lands over a newer value; compare the earlier value in the statement`,
          ),
        );
      }
    }

    return [...found].toSorted();
  }

  private forgottenRow(at: Placed, write: Write, guards: ReadonlyArray<Placed>): string | null {
    const condition = step(write, "where");
    const fences = this.fencesOf(write);

    if (condition === null || write.excused || fences.length === 0) return null;

    const asked = { module: condition.module, node: condition.value };
    const claims = [...fences, JOB_CLAIM];

    return this.namesClaim(asked, write.through) &&
      !this.writes.asksAny(claims, asked, write.through) &&
      !guards.some((guard) => this.writes.mayAsk(claims, guard))
      ? finding(
          write.module === at.module ? write : at,
          `this ${write.operation} of ${write.table?.variable ?? ""} names the row of a claim and not the claim, so a holder that was overtaken still lands it; compare ${fences.join(" or ")} too`,
        )
      : null;
  }

  private leavesClaim(
    { module, node }: Placed,
    write: Write,
    guards: ReadonlyArray<Placed>,
  ): boolean {
    const owner = this.writes.source.functionAround(node);

    if (write.excused || owner === null) return false;

    const claims = owner.params.filter((parameter) => {
      const text = textOf({ module, node: parameter });

      return HANDED_CLAIM.test(text) && !text.includes("=>");
    });
    const asksCaller = guards.some(
      (guard) => this.writes.source.named(guard.module, guard.node)?.kind === "parameter",
    );

    return (
      claims.length > 0 &&
      !asksCaller &&
      !this.mentions(
        owner,
        node,
        claims.flatMap((each) => namesBound(each)),
      )
    );
  }

  private mentions(owner: Node, node: Node, claims: ReadonlyArray<string>): boolean {
    const names = new Set(claims);

    const visit = (each: Node): void => {
      if (each.type === "VariableDeclarator" && each.init !== null && uses(each.init, names)) {
        for (const name of namesBound(each.id)) names.add(name);
      }

      for (const child of childrenOf(each)) visit(child);
    };

    visit(owner);

    return uses(node, names);
  }

  private forgetsEarlierRead({ module, node }: Write): boolean {
    const owner = this.writes.source.functionAround(node);

    return owner !== null && READ_EARLIER.test(textOf({ module, node: owner }));
  }

  private fencesOf({ table }: Write): ReadonlyArray<string> {
    return [...this.fences].filter(
      (fence) =>
        table !== null &&
        fence.startsWith(`${table.name}.`) &&
        !table.keys.some((key) => key.includes(fence.slice(table.name.length + 1))),
    );
  }

  private namesClaim(
    { module, node }: Placed,
    through: Through,
    seen = new Set<unknown>(),
  ): boolean {
    if (seen.has(node)) return false;

    seen.add(node);

    const held = this.writes.source.named(module, node);
    const given = this.writes.given(through, { module, node });

    if (given !== null && given !== "nothing") return this.namesClaim(given, through, seen);

    if (held?.kind === "parameter") {
      return held.node.params.some(
        (parameter) =>
          textOf({ module, node: parameter }).includes(held.name) &&
          NAMES_CLAIM.test(textOf({ module, node: parameter })),
      );
    }

    if (held !== null) {
      const value = this.writes.source.valueOf(module, node);

      return value !== null && this.namesClaim(value, through, seen);
    }

    return childrenOf(node).some((child) =>
      this.namesClaim({ module, node: child }, through, seen),
    );
  }
}
