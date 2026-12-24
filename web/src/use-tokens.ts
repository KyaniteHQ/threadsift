import { useCallback, useMemo, useRef, useState } from "react";

import type { CreatedToken, Token } from "../../src/core/contract/access-wire.ts";
import { fetchTokens, revokeAllTokens } from "./access-api.ts";
import type { Loaded } from "./settings-load-types.ts";
import { markedIds } from "./token-marks.ts";
import type { Attempt } from "./token-marks.ts";
import { useField } from "./use-form.ts";

const NO_TOKENS: ReadonlyArray<Token> = [];

function useTokens(initial: Loaded<ReadonlyArray<Token>>) {
  const [tokens, setList] = useState(initial.kind === "ready" ? initial.view : NO_TOKENS);
  const failed = initial.kind === "failed";
  const writes = useRef(0);

  const adopt = useCallback((list: ReadonlyArray<Token>) => {
    writes.current += 1;
    setList(list);
  }, []);

  const add = useCallback((token: Token) => {
    writes.current += 1;
    setList((current) => [token, ...current]);
  }, []);

  const remove = useCallback((id: number) => {
    writes.current += 1;
    setList((current) => current.filter((token) => token.id !== id));
  }, []);

  const replace = useCallback((changed: Token) => {
    writes.current += 1;
    setList((current) => current.map((token) => (token.id === changed.id ? changed : token)));
  }, []);

  const read = useCallback(async () => {
    const started = writes.current;
    const list = await fetchTokens();

    return writes.current === started ? list : null;
  }, []);

  const reread = useCallback(() => {
    read().then(
      (list) => {
        if (list !== null) setList(list);

        return null;
      },
      () => null,
    );
  }, [read]);

  return { failed, tokens, adopt, read, add, remove, replace, reread };
}

function useBulkRevocation(
  tokens: ReadonlyArray<Token>,
  read: () => Promise<ReadonlyArray<Token> | null>,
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
      const current = await read();
      if (current === null) {
        setState("idle");
        return "changed" as const;
      }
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
  }, [read, setTokens, tokens]);
  return { pending: state === "pending", done: state === "done", run, created };
}

export interface Revealed {
  readonly id: number;
  readonly name: string;
  readonly value: string;
  readonly scopes: CreatedToken["scopes"];
}

function useFailedAttempt(tokens: ReadonlyArray<Token>) {
  const pending = useRef<Attempt | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);

  const begin = useCallback(
    ({ name, scopes }: Readonly<Pick<Attempt, "name" | "scopes">>) => {
      pending.current = { name, scopes, before: tokens.map(({ id }) => id) };
      setAttempt(null);
    },
    [tokens],
  );

  const lost = useCallback(() => {
    setAttempt(pending.current);
  }, []);

  const marked = useMemo(() => markedIds(tokens, attempt), [attempt, tokens]);

  return { begin, lost, marked };
}

interface Shown {
  readonly revealed: Revealed | null;
  readonly refocus: boolean;
}

const NOTHING_SHOWN: Shown = { revealed: null, refocus: false };

const CLOSED: Shown = { revealed: null, refocus: true };

function useReveal(setTokens: (tokens: ReadonlyArray<Token>) => void) {
  const [{ revealed, refocus }, setShown] = useState(NOTHING_SHOWN);

  const show = useCallback((token: CreatedToken, value: string) => {
    setShown({
      revealed: { id: token.id, name: token.name, value, scopes: token.scopes },
      refocus: false,
    });
  }, []);

  const dismiss = useCallback(() => {
    setShown(CLOSED);
  }, []);

  const withdrawn = useCallback((id: number) => {
    setShown((current) => (current.revealed?.id === id ? CLOSED : current));
  }, []);

  const adopt = useCallback(
    (list: ReadonlyArray<Token>) => {
      setTokens(list);
      setShown((current) =>
        current.revealed !== null && !list.some(({ id }) => id === current.revealed?.id)
          ? CLOSED
          : current,
      );
    },
    [setTokens],
  );

  return { revealed, refocus, show, dismiss, withdrawn, adopt };
}

export function useTokenSection(initial: Loaded<ReadonlyArray<Token>>) {
  const [creating, setCreating] = useState(false);
  const name = useField();

  const { failed, tokens, adopt, read, add, remove, replace, reread } = useTokens(initial);
  const reveal = useReveal(adopt);
  const bulk = useBulkRevocation(tokens, read, reveal.adopt);
  const attempt = useFailedAttempt(tokens);
  const { show, withdrawn } = reveal;

  const created = useCallback(
    (token: CreatedToken, value: string) => {
      bulk.created();
      add(token);
      show(token, value);
    },
    [add, bulk, show],
  );

  const revoked = useCallback(
    (id: number) => {
      remove(id);
      withdrawn(id);
    },
    [remove, withdrawn],
  );

  return {
    creating,
    setCreating,
    name,
    failed,
    tokens,
    revoked,
    replace,
    reread,
    bulk,
    created,
    reveal,
    attempt,
  };
}
