import { useCallback, useMemo, useState } from "react";
import type { ComponentProps } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { useField } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import { Alert } from "../kit/Alert.tsx";
import { Part } from "../kit/SettingParts.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { TokenReveal } from "../kit/TokenReveal.tsx";
import { RevokeAll } from "./AccessActions.tsx";
import { NOT_LOADED, tokensState } from "./setting-state.ts";
import { SettingsSection } from "./SettingsSection.tsx";
import { TokenForm } from "./TokenForm.tsx";
import { TokenList } from "./TokenList.tsx";
import type { Revealed, TokenSection } from "./use-tokens.ts";

type NewTokenProps = ComponentProps<typeof TokenForm> &
  Readonly<{ revealed: Revealed | null; dismiss: () => void }>;

function NewToken({ revealed, dismiss, ...form }: NewTokenProps) {
  if (revealed !== null) {
    return (
      <TokenReveal
        key={revealed.value}
        name={revealed.name}
        value={revealed.value}
        scopes={revealed.scopes}
        done={dismiss}
      />
    );
  }

  return (
    <Part name={SETTINGS.newToken} help={SETTINGS.tokensHelp}>
      <TokenForm {...form} />
    </Part>
  );
}

function useRowActions({ revoked, replace, reread }: TokenSection, { ref }: FieldState) {
  const focusEmpty = useCallback(() => {
    ref.current?.focus();
  }, [ref]);

  return useMemo(
    () => ({ removed: revoked, changed: replace, reread, focusEmpty }),
    [focusEmpty, replace, reread, revoked],
  );
}

export function TokensSection({ section }: Readonly<{ section: TokenSection }>) {
  const { loading, reread, failed, tokens, bulk, attempt, reveal } = section;
  const [creating, setCreating] = useState(false);
  const name = useField();
  const actions = useRowActions(section, name);

  const allRevoked = bulk.done && tokens.length === 0;
  const state = failed ? NOT_LOADED : tokensState(tokens.length);

  return (
    <SettingsSection id="tokens" state={loading ? null : state}>
      <Alert text={failed ? SETTINGS.tokensLoadFailed : null} />
      <TokenList tokens={tokens} marked={attempt.marked} actions={actions} />
      {creating || tokens.length === 0 ? null : (
        <div>
          <RevokeAll count={tokens.length} act={bulk.run} />
        </div>
      )}
      {allRevoked ? <p aria-hidden="true">{SETTINGS.revokedAll}</p> : null}
      <SettledAnnouncement text={allRevoked ? SETTINGS.revokedAll : ""} />
      <NewToken
        revealed={reveal.revealed}
        dismiss={reveal.dismiss}
        refocus={reveal.refocus}
        creating={setCreating}
        blocked={bulk.pending}
        name={name}
        created={section.created}
        reread={reread}
        attempt={attempt}
      />
    </SettingsSection>
  );
}
