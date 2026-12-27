import { Visitor, parseSync } from "vite";
import type { ESTree } from "vite";

export interface SourceFile {
  readonly path: string;
  readonly text: string;
  readonly program: ESTree.Program;
}

interface Listed {
  readonly file: string;
  readonly place: string;
  readonly members: ReadonlySet<string>;
}

const ADDRESS =
  /^(?:https?:\/\/\S+|\/[\w@.]\S*|localhost|\[::1\]|(?:[\w-]+\.)+\w{2,}|(?:\d+\.){3}\d+)(?::\d+)?$/u;

const ESCAPE = /\\(?<escaped>\W)/gu;

const ALTERNATIVES = /\((?:\?:|\?<\w+>)?(?<body>[^()]*\|[^()]*)\)/gu;

const WHOLE_PATTERN = /^\^?(?<body>[^()]*\|[^()]*)\$?$/u;

const SHARED_MIN = 2;

export function sourceFile(path: string, text: string): SourceFile {
  const { program, errors } = parseSync(path, text);
  const [error] = errors;

  if (error !== undefined) throw new Error(path + ": " + error.message);

  return { path, text, program };
}

export function lineOf({ path, text }: SourceFile, start: number): string {
  return path + ":" + String(text.slice(0, start).split("\n").length);
}

function textOf(node: ESTree.Node | null | undefined): ReadonlyArray<string> {
  if (node?.type === "Literal") return typeof node.value === "string" ? [node.value] : [];
  if (node?.type === "ArrayExpression") return textOf(node.elements[0]);
  if (node?.type === "TSLiteralType") return textOf(node.literal);

  return node?.type === "TemplateLiteral" && node.expressions.length === 0
    ? node.quasis.map(({ value }) => value.raw)
    : [];
}

function comparedTexts(node: ESTree.Node): ReadonlyArray<string> {
  if (node.type === "ParenthesizedExpression") return comparedTexts(node.expression);
  if (node.type === "LogicalExpression") {
    return [...comparedTexts(node.left), ...comparedTexts(node.right)];
  }

  return node.type === "BinaryExpression" && ["===", "!=="].includes(node.operator)
    ? [...textOf(node.left), ...textOf(node.right)]
    : [];
}

function patternTexts(pattern: string): ReadonlyArray<string> {
  const bodies = [
    ...pattern.matchAll(ALTERNATIVES),
    ...pattern.matchAll(new RegExp(WHOLE_PATTERN, "gu")),
  ];

  return bodies.flatMap(({ groups }) =>
    (groups?.["body"] ?? "").split("|").map((part) => part.replaceAll(ESCAPE, "$<escaped>")),
  );
}

function addressListsOf(file: SourceFile): ReadonlyArray<Listed> {
  const lists: Array<Listed> = [];
  const inner = new Set<ESTree.Node>();

  const keep = (start: number, texts: ReadonlyArray<string>): void => {
    const members = new Set(texts.filter((text) => ADDRESS.test(text)));

    if (members.size >= SHARED_MIN) {
      lists.push({ file: file.path, place: lineOf(file, start), members });
    }
  };

  new Visitor({
    ArrayExpression(node) {
      keep(
        node.start,
        node.elements.flatMap((element) => textOf(element)),
      );
    },
    ObjectExpression(node) {
      keep(
        node.start,
        node.properties.flatMap((property) =>
          property.type === "Property" ? textOf(property.key) : [],
        ),
      );
    },
    LogicalExpression(node) {
      for (const side of [node.left, node.right]) inner.add(side);

      if (!inner.has(node)) keep(node.start, comparedTexts(node));
    },
    SwitchStatement(node) {
      keep(
        node.start,
        node.cases.flatMap(({ test }) => textOf(test)),
      );
    },
    TSUnionType(node) {
      keep(
        node.start,
        node.types.flatMap((type) => textOf(type)),
      );
    },
    Literal(node) {
      if ("regex" in node) keep(node.start, patternTexts(node.regex.pattern));
    },
  }).visit(file.program);

  return lists;
}

export function restatedLists(sources: ReadonlyArray<SourceFile>): ReadonlyArray<string> {
  const lists = sources.flatMap((source) => addressListsOf(source));

  if (lists.length === 0) {
    throw new Error("No list of hosts or paths was found, so none was compared");
  }

  return lists.flatMap((list, at) =>
    lists.slice(at + 1).flatMap((other) => {
      const shared = [...list.members].filter((member) => other.members.has(member));

      return list.file === other.file || shared.length < SHARED_MIN
        ? []
        : [
            `${other.place}: this list repeats ${shared.join(", ")} of the list at ${list.place}, and the two drift apart: export one of them and read it in both places`,
          ];
    }),
  );
}
