import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { abandonedRacers, handMadeRace } from "../shared/abandoned-timers.ts";
import { childrenOf, enclosing, FUNCTIONS, keyOf, propertyOf } from "../shared/tree.ts";

type Node = ESTree.Node;

const HOLDERS: ReadonlySet<string> = new Set([...FUNCTIONS, "Program"]);

const CLASSES: ReadonlySet<string> = new Set(["ClassBody"]);

function isController(node: Node | null): boolean {
  return (
    node?.type === "NewExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "AbortController"
  );
}

function usesOf(scope: Node, matches: (node: Node) => boolean): Array<Node> {
  return childrenOf(scope).flatMap((child) => (matches(child) ? [child] : usesOf(child, matches)));
}

function onlyListened(uses: ReadonlyArray<Node>): boolean {
  return (
    uses.some(({ parent }) => parent !== null && propertyOf(parent) === "signal") &&
    uses.every(({ parent }) => parent !== null && propertyOf(parent) === "signal")
  );
}

function isNeverAborted(node: ESTree.VariableDeclarator): boolean {
  const { id } = node;

  if (id.type === "ObjectPattern") return !id.properties.some((each) => keyOf(each) === "abort");

  const scope = enclosing(node, HOLDERS);

  return (
    id.type === "Identifier" &&
    scope !== null &&
    onlyListened(
      usesOf(scope, (each) => each.type === "Identifier" && each.name === id.name).filter(
        (use) => use.parent !== node,
      ),
    )
  );
}

function isFieldNeverAborted(field: Node): boolean {
  const body = enclosing(field, CLASSES);
  const name = keyOf(field);

  return (
    body !== null &&
    onlyListened(
      usesOf(
        body,
        (each) =>
          each.type === "MemberExpression" &&
          each.object.type === "ThisExpression" &&
          propertyOf(each) === name,
      ),
    )
  );
}

export const stoppableWaitsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a signal that nothing can abort, and a timer that nothing can stop once the wait it bounds is over.",
    },
    messages: {
      never:
        "Nothing can abort this signal, so the call has no deadline. Take the caller's signal, or pass AbortSignal.timeout(...).",
      abandoned:
        "This timer stays pending after the other side has won, so it holds the process and fires later. Pass { signal } and abort it, or clearTimeout its handle in a finally.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        for (const node of [...abandonedRacers(context, call), ...handMadeRace(context, call)]) {
          context.report({ node, messageId: "abandoned" });
        }
      },
      NewExpression(made) {
        for (const node of handMadeRace(context, made)) {
          context.report({ node, messageId: "abandoned" });
        }
      },
      PropertyDefinition(node) {
        if (isController(node.value) && isFieldNeverAborted(node)) {
          context.report({ node, messageId: "never" });
        }
      },
      MemberExpression(node) {
        if (propertyOf(node) === "signal" && isController(node.object)) {
          context.report({ node, messageId: "never" });
        }
      },
      VariableDeclarator(node) {
        if (isController(node.init) && isNeverAborted(node)) {
          context.report({ node, messageId: "never" });
        }
      },
    };
  },
});
