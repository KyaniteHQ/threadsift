import { SugarHigh, parse, tokenize } from "sugar-high/core";
import type { TokenType } from "sugar-high/core";
import { lang, languages } from "sugar-high/lang";

export type CodeColor = "keyword" | "string" | "type" | "name" | "comment" | "added" | "removed";

export interface CodeToken {
  readonly text: string;
  readonly color: CodeColor | null;
}

const COLORED_MAX = 50_000;

const COLORS: Readonly<Record<TokenType, CodeColor | null>> = {
  keyword: "keyword",
  string: "string",
  class: "type",
  property: "name",
  entity: "name",
  comment: "comment",
  identifier: null,
  jsxliterals: null,
  sign: null,
  break: null,
  space: null,
};

const LINE_COLORS: ReadonlyMap<string | undefined, CodeColor> = new Map([
  ["diff-add", "added"],
  ["diff-remove", "removed"],
  ["diff-hunk", "comment"],
  ["diff-meta", "comment"],
]);

const TYPES: Readonly<Record<number, string>> = SugarHigh.TokenTypes;

const isTokenType = (type: string | undefined): type is TokenType =>
  type !== undefined && Object.hasOwn(COLORS, type);

type Config = (typeof languages)[number]["config"];

function diffTokens(code: string, config: Config): ReadonlyArray<CodeToken> {
  return parse(code, config).lines.flatMap(({ value, annotations }, at) => [
    { text: at === 0 ? "" : "\n", color: null },
    { text: value, color: LINE_COLORS.get(annotations[0]) ?? null },
  ]);
}

function lexedTokens(code: string, config: Config): ReadonlyArray<CodeToken> {
  return tokenize(code, config).map(([number, text]) => {
    const type = TYPES[number];

    return { text, color: isTokenType(type) ? COLORS[type] : null };
  });
}

function joined(tokens: ReadonlyArray<CodeToken>): ReadonlyArray<CodeToken> {
  const runs: Array<CodeToken> = [];

  for (const token of tokens) {
    const last = runs.at(-1);

    if (last?.color === token.color) {
      runs[runs.length - 1] = { text: last.text + token.text, color: token.color };
    } else if (token.text !== "") runs.push(token);
  }

  return runs;
}

function isExact(tokens: ReadonlyArray<CodeToken>, code: string): boolean {
  return (
    tokens.every(({ text }) => text.isWellFormed()) &&
    tokens.map(({ text }) => text).join("") === code
  );
}

export function codeTokensOf(code: string, language: string): ReadonlyArray<CodeToken> | null {
  const id = code.length > COLORED_MAX ? undefined : lang(language);
  const found = languages.find((each) => each.id === id);

  if (found === undefined || id === "plaintext") return null;

  const tokens = joined(
    id === "diff" ? diffTokens(code, found.config) : lexedTokens(code, found.config),
  );

  return isExact(tokens, code) ? tokens : null;
}
