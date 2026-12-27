interface TreeNode<Node> {
  readonly children?: ReadonlyArray<Node> | undefined;
}

export function treeNodes<Node extends TreeNode<Node>>(
  root: Node,
  isOpen: (node: Node) => boolean = () => true,
): Array<Node> {
  const found: Array<Node> = [];
  const pending: Array<Node> = [root];

  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    found.push(node);

    if (!isOpen(node)) continue;

    for (const child of (node.children ?? []).toReversed()) pending.push(child);
  }

  return found;
}
