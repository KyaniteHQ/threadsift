import type { ComponentProps } from "react";

import type { Token } from "../../../src/core/contract/access-wire.ts";
import { SETTINGS } from "../base/access-text.ts";
import { Alert } from "../kit/Alert.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { RevokeAll } from "./AccessActions.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { SettingsSection } from "./SettingsSection.tsx";
import { TokenForm } from "./TokenForm.tsx";
import { TokenList } from "./TokenList.tsx";
import { TokenReveal } from "./TokenReveal.tsx";
import { useTokenSection } from "./use-tokens.ts";
import type { Revealed } from "./use-tokens.ts";

type Tokens = Loaded<ReadonlyArray<Token>>;

export function TokensSection({ initial }: Readonly<{ initial: Tokens | undefined }>) {
  return (
    <SettingsSection id="tokens" help={SETTINGS.tokensHelp} pending={initial === undefined}>
      {initial === undefined ? null : <TokenControls initial={initial} />}
    </SettingsSection>
  );
}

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

  return <TokenForm {...form} />;
}

function TokenControls({ initial }: Readonly<{ initial: Tokens }>) {
  const section = useTokenSection(initial);
  const { creating, failed, tokens, bulk, attempt, reveal } = section;
  const allRevoked = bulk.done && tokens.length === 0;
  return (
    <>
      <NewToken
        revealed={reveal.revealed}
        dismiss={reveal.dismiss}
        refocus={reveal.refocus}
        creating={section.setCreating}
        blocked={bulk.pending}
        name={section.name}
        created={section.created}
        reread={section.reread}
        attempt={attempt}
      />
      <Alert text={failed ? SETTINGS.tokensLoadFailed : null} />
      <TokenList
        tokens={tokens}
        marked={attempt.marked}
        removed={section.revoked}
        changed={section.replace}
        reread={section.reread}
        nameField={section.name.ref}
      />
      {creating || tokens.length === 0 ? null : <RevokeAll count={tokens.length} act={bulk.run} />}
      {allRevoked ? <span aria-hidden="true">{SETTINGS.revokedAll}</span> : null}
      <SettledAnnouncement text={allRevoked ? SETTINGS.revokedAll : ""} />
    </>
  );
}
