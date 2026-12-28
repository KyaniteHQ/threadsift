import type { ESTree } from "@oxlint/plugins";

export function importsValue(node: ESTree.ImportDeclaration): boolean {
  return (
    node.importKind !== "type" &&
    (node.specifiers.length === 0 ||
      node.specifiers.some(
        (specifier) => specifier.type !== "ImportSpecifier" || specifier.importKind !== "type",
      ))
  );
}

export function exportsValueFrom(node: ESTree.ExportNamedDeclaration): boolean {
  return (
    node.source !== null &&
    node.exportKind !== "type" &&
    (node.specifiers.length === 0 ||
      node.specifiers.some((specifier) => specifier.exportKind !== "type"))
  );
}
