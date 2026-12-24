import type { Token } from "../../src/core/contract/access-wire.ts";
import { SETTINGS } from "./access-text.ts";
import { RevokeAll } from "./AccessActions.tsx";
import { Alert } from "./Alert.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { SettingsSection } from "./SettingsSection.tsx";
import { SettledAnnouncement } from "./SettledAnnouncement.tsx";
import { TokenForm } from "./TokenForm.tsx";
import { TokenList } from "./TokenList.tsx";
import { TokenReveal } from "./TokenReveal.tsx";
import { useTokenSection } from "./use-tokens.ts";

type Tokens = Loaded<ReadonlyArray<Token>>;

export function TokensSection({ initial }: Readonly<{ initial: Tokens | undefined }>) {
  return (
    <SettingsSection id="tokens" help={SETTINGS.tokensHelp} pending={initial === undefined}>
      {initial === undefined ? null : <TokenControls initial={initial} />}
    </SettingsSection>
  );
}

function TokenControls({ initial }: Readonly<{ initial: Tokens }>) {
  const {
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
  } = useTokenSection(initial);
  const allRevoked = bulk.done && tokens.length === 0;
  return (
    <>
      <TokenForm
        creating={setCreating}
        blocked={bulk.pending}
        name={name}
        created={created}
        reread={reread}
      />
      {revealed === null ? null : (
        <TokenReveal
          key={revealed.value}
          name={revealed.name}
          value={revealed.value}
          scopes={revealed.scopes}
          done={dismiss}
        />
      )}
      <Alert text={failed ? SETTINGS.tokensLoadFailed : null} />
      <TokenList
        tokens={tokens}
        removed={remove}
        changed={replace}
        reread={reread}
        nameField={nameRef}
      />
      {creating || tokens.length === 0 ? null : <RevokeAll count={tokens.length} act={revokeAll} />}
      {allRevoked ? <span aria-hidden="true">{SETTINGS.revokedAll}</span> : null}
      <SettledAnnouncement text={allRevoked ? SETTINGS.revokedAll : ""} />
    </>
  );
}
