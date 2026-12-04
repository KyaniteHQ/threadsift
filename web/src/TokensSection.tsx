import { useCallback, useState } from "react";

import type { Token } from "../../src/core/contract/access-wire.ts";
import { fetchTokens, revokeAllTokens } from "./access-api.ts";
import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { TOKENS_ID } from "./routing.ts";
import type { Loaded } from "./settings-load-types.ts";
import { SettingsSection } from "./SettingsSection.tsx";
import { TokenForm } from "./TokenForm.tsx";
import { TokenList } from "./TokenList.tsx";
import { TokenReveal } from "./TokenReveal.tsx";
import { useField } from "./use-form.ts";

const NO_TOKENS: readonly Token[] = [];

function useTokens(initial: Loaded<readonly Token[]>) {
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

  const clear = useCallback(async () => {
    try {
      await revokeAllTokens();
    } catch (error) {
      let current: readonly Token[];
      try {
        current = await fetchTokens();
      } catch {
        throw error;
      }
      setTokens(current);
      if (current.length > 0) throw error;
      return;
    }
    setTokens(NO_TOKENS);
  }, []);

  return { clear, failed, tokens, add, remove, replace, reread };
}

interface Revealed {
  readonly name: string;
  readonly value: string;
}

export const TOKENS_LINK = { id: TOKENS_ID, title: SETTINGS.tokensTitle };

export function TokensSection({ initial }: Readonly<{ initial: Loaded<readonly Token[]> }>) {
  const name = useField();
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const { ref: nameRef } = name;

  const { clear, failed, tokens, add, remove, replace, reread } = useTokens(initial);

  const created = useCallback(
    (token: Token, value: string) => {
      add(token);
      setRevealed({ name: token.name, value });
    },
    [add],
  );

  const dismiss = useCallback(() => {
    setRevealed(null);
    nameRef.current?.focus();
  }, [nameRef]);

  const revokeAll = useCallback(async () => {
    await clear();
    dismiss();
  }, [clear, dismiss]);

  return (
    <SettingsSection id={TOKENS_ID} title={SETTINGS.tokensTitle} intro={SETTINGS.tokensIntro}>
      <TokenForm name={name} created={created} reread={reread} />
      {revealed === null ? null : (
        <TokenReveal name={revealed.name} value={revealed.value} done={dismiss} />
      )}
      <Alert text={failed ? SETTINGS.tokensLoadFailed : null} />
      <TokenList
        tokens={tokens}
        revokeAll={revokeAll}
        removed={remove}
        changed={replace}
        reread={reread}
        nameField={nameRef}
      />
    </SettingsSection>
  );
}
