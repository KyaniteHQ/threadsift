import { transform } from "lightningcss";
import { z } from "zod";

type Tree = z.infer<ReturnType<typeof z.json>>;

export interface Source {
  readonly path: string;
  readonly text: string;
}

interface Length {
  readonly unit: string;
  readonly value: number;
}

interface Declared {
  readonly at: string;
  readonly path: string;
  readonly name: string;
  readonly value: Tree;
}

const FROM_TOKEN: ReadonlyArray<readonly [kind: string, names: RegExp]> = [
  ["spacing", /^(?:margin|padding|scroll-margin|scroll-padding)(?:-|$)|(?:^|-)gap$|-pad$/u],
  ["position", /^(?:inset(?:-.+)?|top|right|bottom|left)$/u],
  ["font size", /^font(?:-size)?$/u],
  ["radius", /^border(?:-.+)?-radius$/u],
];
const SIZE = /^(?:min-|max-)?(?:width|height)$|^flex-basis$/u;
const HAIRLINE_KINDS = new Set(["spacing", "position"]);

const TEXT_UNITS = new Set(["em", "ch", "ex", "cap", "ic", "lh"]);
const SHARE_UNITS = new Set(["vh", "cqi", "cqw"]);
const GAP = /(?:^|-)gap$/u;
const HAIRLINE_PX = 1;
const REM_PX = 16;

const PROPERTY_OF: Readonly<Record<string, string>> = {
  w: "width",
  h: "height",
  size: "width",
  "min-w": "min-width",
  "max-w": "max-width",
  "min-h": "min-height",
  "max-h": "max-height",
  basis: "flex-basis",
  flex: "flex",
  rounded: "border-radius",
  text: "font-size",
  "grid-cols": "grid-template-columns",
  "grid-rows": "grid-template-rows",
  "outline-offset": "outline-offset",
  "underline-offset": "text-underline-offset",
};
const UTILITY = /(?<![\w-])-?(?<utility>[a-z][a-z-]*)-\[(?<value>[^\]\s]*)\]/gu;
const PROPERTY_UTILITY = /(?<![\w-])\[(?<name>-{0,2}[a-z][a-z-]*):(?<value>[^\]\s]+)\]/gu;
const STYLE_KEY =
  /\b(?<name>(?:margin|padding|inset|top|right|bottom|left|gap|rowGap|columnGap|font|border|scroll|width|height|min|max|flex)[A-Za-z]*)["']?\s*:\s*(?<quote>["'`])(?<value>[^"'`\n]*)\k<quote>/gu;
const INLINE_STYLE = /style=\{\{(?<body>[\s\S]*?)\}\}/gu;
const STYLE_NUMBER = /\b(?<name>[a-z][A-Za-z]*)\s*:\s*(?<value>-?\d+(?:\.\d+)?)(?=\s*(?:,|$))/gu;
const BUILD_RULE = /^@(?:import|source)\s[^;]*;/gmu;
const HAS_LENGTH = /\d(?:[a-z]+)\b/iu;

const isNode = (tree: Tree): tree is Record<string, Tree> =>
  typeof tree === "object" && tree !== null && !Array.isArray(tree);

function nodesIn(tree: Tree): Array<Record<string, Tree>> {
  if (Array.isArray(tree)) return tree.flatMap((child) => nodesIn(child));

  return isNode(tree) ? [tree, ...Object.values(tree).flatMap((child) => nodesIn(child))] : [];
}

function childOf(tree: Tree, ...path: ReadonlyArray<string>): Tree {
  return path.reduce<Tree>((node, key) => (isNode(node) ? (node[key] ?? null) : null), tree);
}

const nameIn = (tree: Tree, ...path: ReadonlyArray<string>): string => {
  const found = childOf(tree, ...path);

  return typeof found === "string" ? found : "";
};

const lengthsIn = (tree: Tree): Array<Length> =>
  nodesIn(tree).flatMap(({ unit, value }) =>
    typeof unit === "string" && typeof value === "number" ? [{ unit, value }] : [],
  );

const variablesIn = (tree: Tree): Array<string> =>
  nodesIn(tree).flatMap((node) =>
    node["type"] === "var" ? [nameIn(node, "value", "name", "ident")] : [],
  );

const textOf = ({ unit, value }: Length) => `${String(Number(value.toFixed(3)))}${unit}`;

const isHairline = ({ unit, value }: Length) => unit === "px" && Math.abs(value) <= HAIRLINE_PX;

function literalsIn(value: Tree, kind: string, shares: boolean): Array<string> {
  return lengthsIn(value).flatMap((length) =>
    length.value === 0 ||
    TEXT_UNITS.has(length.unit) ||
    (shares && SHARE_UNITS.has(length.unit)) ||
    (HAIRLINE_KINDS.has(kind) && isHairline(length))
      ? []
      : [textOf(length)],
  );
}

const kindOf = (name: string) => FROM_TOKEN.find(([, names]) => names.test(name))?.[0];

function namedValue(declaration: Tree): readonly [name: string, value: Tree] {
  const property = nameIn(declaration, "property");

  if (property === "custom") {
    return [nameIn(declaration, "value", "name"), childOf(declaration, "value", "value")];
  }

  return property === "unparsed"
    ? [
        nameIn(declaration, "value", "propertyId", "property"),
        childOf(declaration, "value", "value"),
      ]
    : [property, childOf(declaration, "value")];
}

function declaredIn(tree: Tree, path: string, line: number): Array<Declared> {
  if (Array.isArray(tree)) return tree.flatMap((child) => declaredIn(child, path, line));

  if (!isNode(tree)) return [];

  if (tree["type"] === "unknown") {
    throw new Error(`${path}: the check cannot read an at-rule that CSS does not define`);
  }

  const own = childOf(tree, "loc", "line");
  const here = typeof own === "number" ? own + 1 : line;

  return Object.entries(tree).flatMap(([key, child]) =>
    (key === "declarations" || key === "importantDeclarations") && Array.isArray(child)
      ? child.map((declaration) => {
          const [name, value] = namedValue(declaration);

          return { at: `${path}:${String(here)}`, path, name, value };
        })
      : declaredIn(child, path, here),
  );
}

function declarationsOf({ path, text }: Source): Array<Declared> {
  const found: Array<Declared> = [];

  transform({
    filename: path,
    code: new TextEncoder().encode(text.replaceAll(BUILD_RULE, "")),
    visitor: {
      StyleSheet({ rules }) {
        found.push(...declaredIn(z.json().parse(structuredClone(rules)), path, 1));
      },
    },
  });

  return found;
}

const kebab = (name: string) => name.replaceAll(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);

function writtenIn({ path, text }: Source): Array<Declared> {
  const declared = (index: number, property: string, written: string) => {
    const at = `${path}:${String(text.slice(0, index).split("\n").length)}`;

    return declarationsOf({
      path,
      text: `x{${property}:${written.replaceAll("_", " ")}}`,
    }).map(({ name, value }) => ({ at, path, name, value }));
  };

  return [
    ...[...text.matchAll(UTILITY)].flatMap(({ index, groups }) => {
      const value = groups?.["value"] ?? "";

      return HAS_LENGTH.test(value)
        ? declared(index, PROPERTY_OF[groups?.["utility"] ?? ""] ?? "margin", value)
        : [];
    }),
    ...[...text.matchAll(PROPERTY_UTILITY), ...text.matchAll(STYLE_KEY)].flatMap(
      ({ index, groups }) => {
        const value = groups?.["value"] ?? "";

        return HAS_LENGTH.test(value) ? declared(index, kebab(groups?.["name"] ?? ""), value) : [];
      },
    ),
    ...[...text.matchAll(INLINE_STYLE)].flatMap(({ index, groups }) =>
      [...(groups?.["body"] ?? "").matchAll(STYLE_NUMBER)].flatMap((pair) =>
        declared(index, kebab(pair.groups?.["name"] ?? ""), `${pair.groups?.["value"] ?? ""}px`),
      ),
    ),
  ];
}

function strayLengths(all: ReadonlyArray<Declared>): Array<string> {
  const boxes = new Set(
    all.flatMap(({ name, value }) =>
      name.startsWith("--") || kindOf(name) !== undefined ? [] : variablesIn(value),
    ),
  );
  const local = Map.groupBy(
    all.filter(({ name }) => name.startsWith("--") && !boxes.has(name)),
    ({ name }) => name,
  );

  const definitionsOf = (value: Tree, seen: ReadonlySet<string>): Array<Declared> =>
    variablesIn(value).flatMap((name) =>
      seen.has(name)
        ? []
        : (local.get(name) ?? []).flatMap((definition) =>
            [definition].concat(definitionsOf(definition.value, new Set([...seen, name]))),
          ),
    );

  return all.flatMap((declaration) => {
    const kind = kindOf(declaration.name);

    if (kind === undefined) return [];

    return [declaration, ...definitionsOf(declaration.value, new Set())].flatMap(
      ({ at, name, value }) =>
        [...new Set(literalsIn(value, kind, !GAP.test(declaration.name)))].map(
          (literal) => `${at}: ${name}: ${literal} is a literal ${kind}`,
        ),
    );
  });
}

function sizeOf({ name, value, at, path }: Declared): Array<Declared> {
  const [size, own] =
    name === "flex"
      ? (["flex-basis", childOf(value, "basis")] as const)
      : ([name.replace("inline-size", "width").replace("block-size", "height"), value] as const);

  return SIZE.test(size) && literalsIn(own, "spacing", true).length > 0
    ? [{ at, path, name: size, value: own }]
    : [];
}

const sizeKey = (value: Tree) =>
  JSON.stringify(value).replaceAll(
    /"unit":"rem","value":(?<rems>[\d.e-]+)/gu,
    (_match, rems: string) => `"unit":"px","value":${String(Number(rems) * REM_PX)}`,
  );

function repeatedSizes(all: ReadonlyArray<Declared>): Array<string> {
  const sizes = Map.groupBy(
    all.flatMap((declaration) => sizeOf(declaration)),
    ({ name, value }) => `${name} ${sizeKey(value)}`,
  );

  return [...sizes.values()].flatMap((same) =>
    same.flatMap(({ at, path, name, value }) => {
      const other = same.find((size) => size.path !== path);

      return other === undefined
        ? []
        : [`${at}: ${name}: ${literalsIn(value, "spacing", true).join(" ")} repeats ${other.at}`];
    }),
  );
}

export function lengthProblems(
  sheets: ReadonlyArray<Source>,
  markup: ReadonlyArray<Source>,
): Array<string> {
  const all = [
    ...sheets.flatMap((sheet) => declarationsOf(sheet)),
    ...markup.flatMap((component) => writtenIn(component)),
  ];

  return [...new Set([...strayLengths(all), ...repeatedSizes(all)])];
}
