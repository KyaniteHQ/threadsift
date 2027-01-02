import { isMath, texShownAs } from "./formula-tex.ts";
import { TEXT } from "./text-projection.ts";
import type { HastNode } from "./text-projection.ts";
import { treeNodes } from "./tree-nodes.ts";

export const FORMULA = "formula";

const CODE: ReadonlySet<string | undefined> = new Set(["pre", "code"]);

const EMPHASIS: ReadonlySet<string | undefined> = new Set(["em", "strong", "del"]);

const LETTER =
  /[[\p{L}\p{N}]--[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]]/v;

const SPACE = /\s/u;

const OPENS_CALL = /[$({]/u;

const textOf = (node: Readonly<HastNode>): string =>
  treeNodes<HastNode>(node)
    .map(({ value = "" }) => value)
    .join("");

interface Dollars {
  readonly child: number;
  readonly at: number;
  readonly size: number;
  readonly offset: number;
}

interface Place {
  readonly child: number;
  readonly at: number;
}

interface Found {
  readonly from: Place;
  readonly to: Place;
  readonly tex: string;
  readonly block: boolean;
  readonly offsets: readonly [from: number, to: number];
}

interface Leaf {
  readonly node: HastNode;
  readonly within: ReadonlyArray<HastNode>;
}

function isEscaped(source: string, offset: number): boolean {
  let first = offset;

  while (source.charAt(first - 1) === "\\") first -= 1;

  return (offset - first) % 2 === 1;
}

function placesOf(text: string): ReadonlyArray<number> {
  return Array.from(text.matchAll(/\$/gu), ({ index }) => index);
}

function dollarsIn(
  { type, value = "", position }: Readonly<HastNode>,
  child: number,
  source: string,
): ReadonlyArray<Dollars> {
  const start = position?.start.offset;
  const end = position?.end?.offset;

  if (type !== "text" || start === undefined || end === undefined) return [];

  const shown = placesOf(value);
  const written = placesOf(source.slice(start, end));

  if (shown.length !== written.length) return [];

  const runs: Array<Dollars> = [];

  shown.forEach((at, index) => {
    const offset = start + (written[index] ?? 0);
    const last = runs.at(-1);

    if (isEscaped(source, offset)) return;

    if (last !== undefined && last.offset + last.size === offset) {
      runs[runs.length - 1] = { ...last, size: last.size + 1 };
    } else runs.push({ child, at, size: 1, offset });
  });

  return runs;
}

function opens({ offset }: Readonly<Dollars>, source: string): boolean {
  const before = source.charAt(offset - 1);

  return (
    before !== "$" &&
    before !== "\\" &&
    !LETTER.test(before) &&
    !SPACE.test(source.charAt(offset + 1))
  );
}

function closes({ offset }: Readonly<Dollars>, source: string): boolean {
  const after = source.charAt(offset + 1);

  return (
    !SPACE.test(source.charAt(offset - 1)) &&
    !LETTER.test(after) &&
    !OPENS_CALL.test(after) &&
    !(after === "." && LETTER.test(source.charAt(offset + 2)))
  );
}

function between(
  siblings: ReadonlyArray<HastNode>,
  from: Readonly<Place>,
  to: Readonly<Place>,
): ReadonlyArray<HastNode> {
  return siblings.slice(from.child, to.child + 1).flatMap((node, index): Array<HastNode> => {
    const start = index === 0 ? from.at : 0;
    const end = from.child + index === to.child ? to.at : undefined;

    if (start === 0 && end === undefined) return [node];

    const value = (node.value ?? "").slice(start, end);

    return value === "" ? [] : [{ type: node.type, value }];
  });
}

const isPlain = (node: Readonly<HastNode>): boolean =>
  node.type === "text" ||
  ((node.type === "raw" || node.tagName === "br" || EMPHASIS.has(node.tagName)) &&
    !textOf(node).includes("$"));

function texBetween(
  siblings: ReadonlyArray<HastNode>,
  open: Readonly<Dollars>,
  close: Readonly<Dollars>,
  source: string,
): string | null {
  const block = open.size === 2;

  if (!block && !(opens(open, source) && closes(close, source))) return null;

  const start = { child: open.child, at: open.at + open.size };
  const nodes = between(siblings, start, close);
  const [first, ...others] = nodes;

  if (first?.tagName === "code") return !block && others.length === 0 ? textOf(first) : null;

  if (!nodes.every((node) => isPlain(node))) return null;

  const shown = nodes.map((node) => textOf(node)).join("");
  const tex = texShownAs(shown, source.slice(open.offset + open.size, close.offset));

  return tex !== null && tex !== "" && isMath(shown.trim(), tex, block) ? tex : null;
}

function formulasIn(siblings: ReadonlyArray<HastNode>, source: string): ReadonlyArray<Found> {
  const signs = siblings.flatMap((node, child) => dollarsIn(node, child, source));
  const found: Array<Found> = [];

  for (let at = 0; at < signs.length; at += 1) {
    const open = signs[at];

    if (open === undefined || open.size > 2) continue;

    let end = at + 1;

    while (open.size === 2 && signs[end]?.size === 1) end += 1;

    const close = signs[end];
    const tex = close?.size === open.size ? texBetween(siblings, open, close, source) : null;

    if (close === undefined || tex === null) continue;

    found.push({
      from: open,
      to: { child: close.child, at: close.at + close.size },
      tex,
      block: open.size === 2,
      offsets: [open.offset, close.offset + close.size],
    });
    at = end;
  }

  return found;
}

function leavesOf(
  nodes: ReadonlyArray<HastNode>,
  within: ReadonlyArray<HastNode> = [],
): ReadonlyArray<Leaf> {
  return nodes.flatMap((node) =>
    EMPHASIS.has(node.tagName)
      ? leavesOf(node.children ?? [], [...within, node])
      : [{ node, within }],
  );
}

function cutEmphasis(siblings: ReadonlyArray<HastNode>, source: string): ReadonlySet<HastNode> {
  if (!siblings.some(({ tagName }) => EMPHASIS.has(tagName))) return new Set();

  const leaves = leavesOf(siblings);

  const formulas = formulasIn(
    leaves.map(({ node }) => node),
    source,
  );

  return new Set(
    formulas.flatMap(({ from, to }) => {
      const first = leaves[from.child]?.within ?? [];
      const last = leaves[to.child]?.within ?? [];

      return [
        first.filter((node) => !last.includes(node)),
        last.filter((node) => !first.includes(node)),
      ].flat();
    }),
  );
}

function without(
  cut: ReadonlySet<HastNode>,
  siblings: ReadonlyArray<HastNode>,
): ReadonlyArray<HastNode> {
  return siblings.flatMap((node) => {
    if (cut.size === 0 || !EMPHASIS.has(node.tagName)) return [node];

    const children = without(cut, node.children ?? []);

    return cut.has(node) ? children : [Object.assign({}, node, { children })];
  });
}

export function rehypeFormulas() {
  return (tree: Readonly<HastNode>, file: Readonly<{ value: unknown }>): HastNode => {
    const source = TEXT.parse(file.value);

    const visit = (node: Readonly<HastNode>): HastNode => {
      const { children, tagName } = node;

      if (children === undefined || CODE.has(tagName)) return node;

      const shown = EMPHASIS.has(tagName)
        ? children
        : without(cutEmphasis(children, source), children);

      return { ...node, children: drawn(shown) };
    };

    const drawn = (siblings: ReadonlyArray<HastNode>): ReadonlyArray<HastNode> => {
      const nodes: Array<HastNode> = [];
      let from: Place = { child: 0, at: 0 };

      for (const { to, tex, block, offsets, ...found } of formulasIn(siblings, source)) {
        nodes.push(...between(siblings, from, found.from).map((node) => visit(node)), {
          type: "element",
          tagName: FORMULA,
          properties: { dataTex: tex, dataBlock: block, dataOffsets: offsets },
          children: between(siblings, found.from, to),
        });
        from = to;
      }

      const rest = between(siblings, from, { child: siblings.length, at: 0 });

      return [...nodes, ...rest.map((node) => visit(node))];
    };

    return source.includes("$") ? visit(tree) : tree;
  };
}
