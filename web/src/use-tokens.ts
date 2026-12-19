import { useCallback, useState } from "react";

import type { CreatedToken, Token } from "../../src/core/contract/access-wire.ts";
import { fetchTokens, revokeAllTokens } from "./access-api.ts";
import type { Loaded } from "./settings-load-types.ts";
import { useField } from "./use-form.ts";

const NO_TOKENS: ReadonlyArray<Token> = [];

function useTokens(initial: Loaded<ReadonlyArray<Token>>) {
  const [tokens, setTokens] = useState(initial.kind === "ready" ? initial.view : NO_TOKENS);
  const failed = initial.kind === "failed";

  const add = useCallback((token: Token) => {
    setTokens((current) => [token, ...current]);
  }, []);

  const remove = useCallback((id: number) => {
    setTokens((current) => current.filter((token) => token.id !== id));
  }, []);

  const replace = useCallback((changed: Token) => {
    setTokens((current) => current.map((token) => (token.id === changed.id ? changed : token)));
  }, []);

  const reread = useCallback(() => {
    fetchTokens().then(setTokens, () => null);
  }, []);

  return { failed, tokens, setTokens, add, remove, replace, reread };
}

function useBulkRevocation(
  tokens: ReadonlyArray<Token>,
  setTokens: (tokens: ReadonlyArray<Token>) => void,
) {
  const [state, setState] = useState<"idle" | "pending" | "done">("idle");
  const created = useCallback(() => {
    setState("idle");
  }, []);
  const run = useCallback(async () => {
    const ids = tokens.map(({ id }) => id);
    setState("pending");
    try {
      const result = await revokeAllTokens(ids).catch(() => "unconfirmed" as const);
      const current = await fetchTokens();
      setTokens(current);
      if (result === "revoked" || current.length === 0) {
        setState("done");
        return "done" as const;
      }
      if (
        result === "unconfirmed" &&
        current.length === ids.length &&
        current.every(({ id }) => ids.includes(id))
      ) {
        throw new Error("Token revocation was not confirmed");
      }
      setState("idle");
      return "changed" as const;
    } catch (error) {
      setState("idle");
      throw error;
    }
  }, [setTokens, tokens]);
  return { pending: state === "pending", done: state === "done", run, created };
}

interface Revealed {
  readonly name: string;
  readonly value: string;
  readonly scopes: CreatedToken["scopes"];
}

export function useTokenSection(initial: Loaded<ReadonlyArray<Token>>) {
  const [creating, setCreating] = useState(false);
  const name = useField();
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const { ref: nameRef } = name;

  const { failed, tokens, setTokens, add, remove, replace, reread } = useTokens(initial);
  const bulk = useBulkRevocation(tokens, setTokens);

  const created = useCallback(
    (token: CreatedToken, value: string) => {
      bulk.created();
      add(token);
      setRevealed({ name: token.name, value, scopes: token.scopes });
    },
    [add, bulk],
  );

  const dismiss = useCallback(() => {
    setRevealed(null);
    nameRef.current?.focus();
  }, [nameRef]);

  const revokeAll = useCallback(async () => {
    const result = await bulk.run();
    if (result === "done") dismiss();
    return result;
  }, [bulk, dismiss]);

  return {
    creating,
    setCreating,
    name,
    revealed,
    nameRef,
    failed,
    tokens,
    remove,
    replace,
    reread,
    bulk,
    created,
    dismiss,
    revokeAll,
  };
}
