import { useCallback, useRef, useState } from "react";
import type { RefObject } from "react";

import type { Token } from "../../../src/core/contract/access-wire.ts";
import { SETTINGS } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import { watchFocus } from "../base/focus-watch.ts";
import { useFlow } from "../base/use-flow.ts";
import { changeBudget, revokeToken } from "../data/access-api.ts";
import { Alert } from "../kit/Alert.tsx";
import { BUDGET_START, reduceBudget, rowBudget } from "./token-budget.ts";
import { START, askedId, reduceRevoke } from "./token-revoke.ts";
import type { RevokeFlow } from "./token-revoke.ts";
import { TokenRow } from "./TokenRow.tsx";

function neighbourOf(tokens: ReadonlyArray<Token>, id: number): number | null {
  const index = tokens.findIndex((token) => token.id === id);

  return (tokens[index + 1] ?? tokens[index - 1])?.id ?? null;
}

function revokeFailure(tokens: ReadonlyArray<Token>, flow: Readonly<RevokeFlow>): string | null {
  if (flow.kind !== "failed") return null;

  const token = tokens.find(({ id }) => id === flow.id);

  return token === undefined ? null : filled(SETTINGS.revokeFailed, { name: token.name });
}

function useRevoke(
  tokens: ReadonlyArray<Token>,
  removed: (id: number) => void,
  nameField: RefObject<HTMLInputElement | null>,
) {
  const [flow, send] = useFlow(reduceRevoke, START);
  const requests = useRef(0);

  const ask = useCallback(
    (id: number) => {
      send({ kind: "ask", id });
    },
    [send],
  );

  const cancel = useCallback(
    (id: number) => {
      send({ kind: "cancel", id });
    },
    [send],
  );

  const revoke = useCallback(
    async (id: number) => {
      const request = requests.current + 1;

      if (!send({ kind: "begin", id, request })) return;

      requests.current = request;

      const next = neighbourOf(tokens, id);
      const focus = watchFocus();

      try {
        await revokeToken(id);
      } catch {
        send({ kind: "refuse", id, request });

        return;
      } finally {
        focus.stop();
      }

      const unmoved = focus.unmoved();

      removed(id);
      send({ kind: "revoked", id, next: unmoved ? next : null });

      if (next === null && unmoved) nameField.current?.focus();
    },
    [nameField, removed, send, tokens],
  );

  return { flow, actions: { ask, cancel, revoke } };
}

function useBudget(changed: (token: Token) => void, reread: () => void) {
  const [flow, send] = useFlow(reduceBudget, BUDGET_START);
  const requests = useRef(0);

  const editBudget = useCallback(
    (id: number) => {
      send({ kind: "edit", id });
    },
    [send],
  );

  const cancelBudget = useCallback(
    (id: number) => {
      send({ kind: "cancel", id });
    },
    [send],
  );

  const saveBudget = useCallback(
    async (id: number, dailyBudget: number | null) => {
      const request = requests.current + 1;

      if (!send({ kind: "begin", id, request })) return;

      requests.current = request;

      let token: Token;

      try {
        token = await changeBudget(id, dailyBudget);
      } catch {
        send({ kind: "refuse", id, request });
        reread();

        return;
      }

      if (send({ kind: "saved", id, request })) changed(token);
    },
    [changed, reread, send],
  );

  return { flow, actions: { editBudget, cancelBudget, saveBudget } };
}

export function TokenList({
  tokens,
  marked,
  removed,
  changed,
  reread,
  nameField,
}: Readonly<{
  tokens: ReadonlyArray<Token>;
  marked: ReadonlyArray<number>;
  removed: (id: number) => void;
  changed: (token: Token) => void;
  reread: () => void;
  nameField: RefObject<HTMLInputElement | null>;
}>) {
  const [now] = useState(Date.now);
  const revoke = useRevoke(tokens, removed, nameField);
  const budget = useBudget(changed, reread);
  const { flow } = revoke;

  const asking = askedId(flow);
  const focusId = flow.kind === "idle" ? flow.focus : null;
  const focusBudgetId = budget.flow.kind === "idle" ? budget.flow.focus : null;

  return (
    <>
      <Alert text={revokeFailure(tokens, flow)} />
      {tokens.length === 0 ? null : (
        <ul role="list" className="m-0 flex max-w-(--settings-form) list-none flex-col gap-s4 p-0">
          {tokens.map((token) => (
            <TokenRow
              key={token.id}
              token={token}
              marked={marked.includes(token.id)}
              now={now}
              asking={asking === token.id}
              revoking={flow.kind === "revoking"}
              focusRevoke={focusId === token.id}
              focusBudget={focusBudgetId === token.id}
              budget={rowBudget(budget.flow, token.id)}
              revokeActions={revoke.actions}
              budgetActions={budget.actions}
            />
          ))}
        </ul>
      )}
    </>
  );
}
