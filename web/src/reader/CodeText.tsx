import { Fragment } from "react";

import type { CodeToken } from "./code-colors.ts";
import { Mark } from "./Mark.tsx";

export interface CodePart {
  readonly key: number;
  readonly text: string;
  readonly highlights: string | null;
}

interface PlacedToken extends CodeToken {
  readonly from: number;
}

function placed(tokens: ReadonlyArray<CodeToken>): ReadonlyArray<PlacedToken> {
  let from = 0;

  return tokens.map((token) => {
    const here = { ...token, from };

    from += token.text.length;

    return here;
  });
}

function Colored({ text, color }: Readonly<Pick<CodeToken, "text" | "color">>) {
  return color === null ? text : <span className={`code-${color}`}>{text}</span>;
}

function Cut({
  tokens,
  from,
  to,
}: Readonly<{ tokens: ReadonlyArray<PlacedToken>; from: number; to: number }>) {
  return tokens.map(({ from: at, text, color }) => {
    const own = text.slice(Math.max(from - at, 0), Math.max(to - at, 0));

    return own === "" ? null : <Colored key={at} text={own} color={color} />;
  });
}

export function CodeText({
  parts,
  tokens = null,
}: Readonly<{ parts: ReadonlyArray<CodePart>; tokens?: ReadonlyArray<CodeToken> | null }>) {
  const all = tokens === null ? null : placed(tokens);

  return parts.map(({ key, text, highlights }) => {
    if (highlights !== null) {
      return (
        <Mark key={key} data-highlights={highlights}>
          {text}
        </Mark>
      );
    }

    return (
      <Fragment key={key}>
        {all === null ? text : <Cut tokens={all} from={key} to={key + text.length} />}
      </Fragment>
    );
  });
}
