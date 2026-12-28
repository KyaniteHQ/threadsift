import { parseSync } from "vite";
import type { ESTree } from "vite";

export interface SourceFile {
  readonly path: string;
  readonly text: string;
  readonly program: ESTree.Program;
  readonly sourceOf: (node: ESTree.Node) => ESTree.Node;
}

const MAX_ALIAS_DEPTH = 4;

function isNode(value: unknown): value is ESTree.Node {
  return typeof value === "object" && value !== null && "type" in value && "start" in value;
}

function childrenOf(node: ESTree.Node): ReadonlyArray<ESTree.Node> {
  return Object.values(node)
    .flat()
    .filter((value) => isNode(value));
}

function declaredIn(scope: ESTree.Node, name: string): ESTree.Node | null | undefined {
  const statements = scope.type === "Program" || scope.type === "BlockStatement" ? scope.body : [];

  for (const statement of statements) {
    const declaration =
      statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;

    if (declaration?.type !== "VariableDeclaration") continue;

    for (const { id, init } of declaration.declarations) {
      if (id.type === "Identifier" && id.name === name) {
        return declaration.kind === "const" ? init : null;
      }
    }
  }

  const isBound =
    (scope.type === "FunctionDeclaration" ||
      scope.type === "FunctionExpression" ||
      scope.type === "ArrowFunctionExpression") &&
    scope.params.some((parameter) => parameter.type === "Identifier" && parameter.name === name);

  return isBound ? null : undefined;
}

function withoutTypes(node: ESTree.Node): ESTree.Node {
  return node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "ParenthesizedExpression"
    ? withoutTypes(node.expression)
    : node;
}

export function sourceFile(path: string, text: string): SourceFile {
  const { program, errors } = parseSync(path, text);
  const [error] = errors;

  if (error !== undefined) throw new Error(path + ": " + error.message);

  const parents = new Map<ESTree.Node, ESTree.Node>();
  const waiting: Array<ESTree.Node> = [program];

  for (let node = waiting.pop(); node !== undefined; node = waiting.pop()) {
    for (const child of childrenOf(node)) {
      parents.set(child, node);
      waiting.push(child);
    }
  }

  const sourceOf = (node: ESTree.Node, depth = 0): ESTree.Node => {
    const bare = withoutTypes(node);

    if (bare.type !== "Identifier" || depth > MAX_ALIAS_DEPTH) return bare;

    for (let scope = parents.get(bare); scope !== undefined; scope = parents.get(scope)) {
      const declared = declaredIn(scope, bare.name);

      if (declared === null) return bare;
      if (declared !== undefined) return sourceOf(declared, depth + 1);
    }

    return bare;
  };

  return { path, text, program, sourceOf };
}

export function lineOf({ path, text }: SourceFile, start: number): string {
  return path + ":" + String(text.slice(0, start).split("\n").length);
}
