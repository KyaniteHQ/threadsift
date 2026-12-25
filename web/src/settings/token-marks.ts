import type { Token } from "../../../src/core/contract/access-wire.ts";
import type { Scope } from "../../../src/core/contract/agent-token-contract.ts";

export interface Attempt {
  readonly name: string;
  readonly scopes: ReadonlyArray<Scope>;
  readonly before: ReadonlyArray<number>;
}

function sameScopes(token: Token, scopes: ReadonlyArray<Scope>): boolean {
  if ("kind" in token.scopes) return false;

  const held = token.scopes;

  return held.length === scopes.length && scopes.every((scope) => held.includes(scope));
}

export function markedIds(
  tokens: ReadonlyArray<Token>,
  attempt: Readonly<Attempt> | null,
): ReadonlyArray<number> {
  if (attempt === null) return [];

  return tokens.flatMap((token) =>
    !attempt.before.includes(token.id) &&
    token.name === attempt.name &&
    sameScopes(token, attempt.scopes)
      ? [token.id]
      : [],
  );
}
