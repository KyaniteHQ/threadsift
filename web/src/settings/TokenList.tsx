import { useState } from "react";

import type { Token } from "../../../src/core/contract/access-wire.ts";
import { TokenRow } from "./TokenRow.tsx";
import type { RowActions } from "./TokenRow.tsx";

export function TokenList({
  tokens,
  marked,
  actions,
}: Readonly<{
  tokens: ReadonlyArray<Token>;
  marked: ReadonlyArray<number>;
  actions: RowActions;
}>) {
  const [now] = useState(Date.now);

  return tokens.length === 0 ? null : (
    <ul role="list">
      {tokens.map((token) => (
        <TokenRow
          key={token.id}
          token={token}
          marked={marked.includes(token.id)}
          now={now}
          actions={actions}
        />
      ))}
    </ul>
  );
}
