import { Visitor } from "vite";
import type { ESTree } from "vite";

import { lineOf } from "./source-scope.ts";
import type { SourceFile } from "./source-scope.ts";

interface Listed {
  readonly file: string;
  readonly place: string;
  readonly members: ReadonlySet<string>;
}

interface Lists {
  readonly addresses: ReadonlyArray<Listed>;
  readonly words: ReadonlyArray<Listed>;
}

const ADDRESS =
  /^(?:https?:\/\/\S+|\/[\w@.]\S*|localhost|\[::1\]|(?:[\w-]+\.)+\w{2,}|(?:\d+\.){3}\d+)(?::\d+)?$/u;

const ESCAPE = /\\(?<escaped>\W)/gu;

const ALTERNATIVES = /\((?:\?:|\?<\w+>)?(?<body>[^()]*\|[^()]*)\)/gu;

const WHOLE_PATTERN = /^\^?(?<body>[^()]*\|[^()]*)\$?$/u;

const SHARED_MIN = 2;
const WORDS_MIN = 3;
const NEAR_COPY_MIN = 4;

function textOf(node: ESTree.Node | null | undefined, file: SourceFile): ReadonlyArray<string> {
  const source = node === null || node === undefined ? null : file.sourceOf(node);

  if (source?.type === "Literal") return typeof source.value === "string" ? [source.value] : [];
  if (source?.type === "ArrayExpression") return textOf(source.elements[0], file);
  if (source?.type === "TSLiteralType") return textOf(source.literal, file);

  return source?.type === "TemplateLiteral" && source.expressions.length === 0
    ? source.quasis.map(({ value }) => value.raw)
    : [];
}

function comparedTexts(node: ESTree.Node, file: SourceFile): ReadonlyArray<string> {
  if (node.type === "ParenthesizedExpression") return comparedTexts(node.expression, file);
  if (node.type === "LogicalExpression") {
    return [...comparedTexts(node.left, file), ...comparedTexts(node.right, file)];
  }

  return node.type === "BinaryExpression" && ["===", "!=="].includes(node.operator)
    ? [...textOf(node.left, file), ...textOf(node.right, file)]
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

function listsOf(file: SourceFile): Lists {
  const addresses: Array<Listed> = [];
  const words: Array<Listed> = [];
  const inner = new Set<ESTree.Node>();

  const keep = (start: number, texts: ReadonlyArray<string>): void => {
    const members = new Set(texts.filter((text) => ADDRESS.test(text)));

    if (members.size >= SHARED_MIN) {
      addresses.push({ file: file.path, place: lineOf(file, start), members });
    }
  };

  new Visitor({
    ArrayExpression(node) {
      const texts = node.elements.flatMap((element) => textOf(element, file));

      keep(node.start, texts);

      if (texts.length === node.elements.length && texts.length >= WORDS_MIN) {
        words.push({ file: file.path, place: lineOf(file, node.start), members: new Set(texts) });
      }
    },
    ObjectExpression(node) {
      keep(
        node.start,
        node.properties.flatMap((property) =>
          property.type === "Property" ? textOf(property.key, file) : [],
        ),
      );
    },
    LogicalExpression(node) {
      for (const side of [node.left, node.right]) inner.add(side);

      if (!inner.has(node)) keep(node.start, comparedTexts(node, file));
    },
    SwitchStatement(node) {
      keep(
        node.start,
        node.cases.flatMap(({ test }) => textOf(test, file)),
      );
    },
    TSUnionType(node) {
      keep(
        node.start,
        node.types.flatMap((type) => textOf(type, file)),
      );
    },
    Literal(node) {
      if ("regex" in node) keep(node.start, patternTexts(node.regex.pattern));
    },
  }).visit(file.program);

  return { addresses, words };
}

function sharedOf(list: Listed, other: Listed): ReadonlyArray<string> {
  return [...list.members].filter((member) => other.members.has(member));
}

function repeatsWords(list: Listed, other: Listed): boolean {
  const shared = sharedOf(list, other).length;
  const extra = list.members.size + other.members.size - 2 * shared;

  return extra === 0
    ? [...list.members].join("\n") === [...other.members].join("\n")
    : extra === 1 && shared >= NEAR_COPY_MIN;
}

function repeatedIn(
  lists: ReadonlyArray<Listed>,
  repeats: (list: Listed, other: Listed) => boolean,
): ReadonlyArray<string> {
  return lists.flatMap((list, at) =>
    lists
      .slice(at + 1)
      .flatMap((other) =>
        list.file !== other.file && repeats(list, other)
          ? [
              `${other.place}: this list repeats ${sharedOf(list, other).join(", ")} of the list at ${list.place}, and the two drift apart: export one of them and read it in both places`,
            ]
          : [],
      ),
  );
}

export function restatedLists(sources: ReadonlyArray<SourceFile>): ReadonlyArray<string> {
  const lists = sources.map((source) => listsOf(source));
  const addresses = lists.flatMap((list) => list.addresses);

  if (addresses.length === 0) {
    throw new Error("No list of hosts or paths was found, so none was compared");
  }

  return [
    ...repeatedIn(addresses, (list, other) => sharedOf(list, other).length >= SHARED_MIN),
    ...repeatedIn(
      lists.flatMap(({ words }) => words),
      repeatsWords,
    ),
  ];
}
