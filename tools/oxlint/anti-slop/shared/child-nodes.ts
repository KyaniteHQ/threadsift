import type { ESTree } from "@oxlint/plugins";

export type VisitorKeys = Readonly<Record<string, readonly string[]>>;

function isNode(value: unknown): value is ESTree.Node {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string"
  );
}

export function* childNodes(node: ESTree.Node, visitorKeys: VisitorKeys): Iterable<ESTree.Node> {
  const fields = node as unknown as Readonly<Record<string, unknown>>;
  for (const key of visitorKeys[node.type] ?? []) {
    const value = fields[key];
    if (isNode(value)) yield value;
    else if (Array.isArray(value)) {
      for (const child of value) {
        if (isNode(child)) yield child;
      }
    }
  }
}
