import { useCallback, useMemo, useRef, useState } from "react";

import type { CreatedToken, Token } from "../../../src/core/contract/access-wire.ts";
import type { Loaded } from "../base/loaded.ts";
import { useReadAgain } from "../base/seen-again.ts";
import { useField } from "../base/use-form.ts";
import { fetchTokens, revokeAllTokens } from "../data/access-api.ts";
import type { RevealedToken } from "../kit/TokenReveal.tsx";
import { markedIds } from "./token-marks.ts";
import type { Attempt } from "./token-marks.ts";

const NO_TOKENS: ReadonlyArray<Token> = [];

const NOT_READ = Promise.resolve(NO_TOKENS);

function useTokens(initial: Loaded<ReadonlyArray<Token>>) {
  const [tokens, setList] = useState(initial.kind === "ready" ? initial.view : NO_TOKENS);
  const [failed, setFailed] = useState(initial.kind === "failed");
  const writes = useRef(0);
  const newest = useRef(NOT_READ);
  const revoked = useRef(new Set<number>());

  const add = useCallback((token: Token) => {
    if (revoked.current.has(token.id)) return false;

    writes.current += 1;
    setList((current) =>
      current.some(({ id }) => id === token.id) ? current : [token, ...current],
    );

    return true;
  }, []);

  const remove = useCallback((id: number) => {
    revoked.current.add(id);
    writes.current += 1;
    setList((current) => current.filter((token) => token.id !== id));
  }, []);

  const replace = useCallback((changed: Token) => {
    writes.current += 1;
    setList((current) => current.map((token) => (token.id === changed.id ? changed : token)));
  }, []);

  const read = useCallback(function read(): Promise<ReadonlyArray<Token>> {
    const before = writes.current;
    const mine: Promise<ReadonlyArray<Token>> = fetchTokens().then((list) => {
      if (writes.current !== before) return read();

      return newest.current === mine ? list : newest.current;
    });

    newest.current = mine;

    return mine;
  }, []);

  const show = useCallback((list: ReadonlyArray<Token>) => {
    setList(list);
    setFailed(false);
  }, []);

  return { failed, tokens, show, read, add, remove, replace };
}

function useBulkRevocation(
  tokens: ReadonlyArray<Token>,
  read: () => Promise<ReadonlyArray<Token>>,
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

export type Revealed = RevealedToken & Readonly<Pick<CreatedToken, "id">>;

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

function useReread(
  read: () => Promise<ReadonlyArray<Token>>,
  adopt: (list: ReadonlyArray<Token>) => void,
) {
  return useCallback(() => {
    read().then(
      (list) => {
        adopt(list);

        return null;
      },
      () => null,
    );
  }, [adopt, read]);
}

export function useTokenSection(initial: Loaded<ReadonlyArray<Token>>) {
  const [creating, setCreating] = useState(false);
  const name = useField();

  const { failed, tokens, show: showList, read, add, remove, replace } = useTokens(initial);
  const reveal = useReveal(showList);
  const bulk = useBulkRevocation(tokens, read, reveal.adopt);
  const attempt = useFailedAttempt(tokens);
  const { show, withdrawn, adopt } = reveal;

  const reread = useReread(read, adopt);

  useReadAgain(reread);

  const created = useCallback(
    (token: CreatedToken, value: string) => {
      if (!add(token)) return;

      bulk.created();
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
