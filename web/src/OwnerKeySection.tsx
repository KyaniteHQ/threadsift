import { useCallback, useState } from "react";

import { changeOwnerKey } from "./access-api.ts";
import { OWNER_KEY, SPENT_RESET_CODE } from "./access-text.ts";
import { SignOutAll } from "./AccessActions.tsx";
import { useLibraryDatabase } from "./database-context.ts";
import { OwnerKeyField, UsernameHint, useOwnerKeyVisibility } from "./OwnerKeyField.tsx";
import { OwnerKeyReveal } from "./OwnerKeyReveal.tsx";
import { SettingsSection } from "./SettingsSection.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useField, useSubmit } from "./use-form.ts";

export const OWNER_KEY_LINK = { id: "owner-key", title: OWNER_KEY.title };

function ChangeOwnerKeyForm({ issued }: Readonly<{ issued: (key: string) => void }>) {
  const current = useField();
  const { shown, toggle, hide } = useOwnerKeyVisibility();
  const [needsReset, setNeedsReset] = useState(false);

  const run = useCallback(async () => {
    current.fail(null);
    const result = await changeOwnerKey(current.value);

    if (result.kind === "ok") {
      issued(result.ownerKey);
      return;
    }

    hide();
    current.clear();
    if (result.kind === "owner-key-required") {
      setNeedsReset(true);
    } else {
      current.fail(result.kind === "wrong-current-key" ? OWNER_KEY.currentWrong : OWNER_KEY.failed);
    }
  }, [current, hide, issued]);
  const { busy, onSubmit } = useSubmit(run);

  return needsReset ? (
    <div className="stack">
      <output>{OWNER_KEY.needsReset}</output>
      <p>{OWNER_KEY.resetAfterSignOut}</p>
    </div>
  ) : (
    <form className="stack" method="post" onSubmit={onSubmit}>
      <UsernameHint />
      <OwnerKeyField field={current} label={OWNER_KEY.current} shown={shown} toggle={toggle} />
      <SwapButton label={OWNER_KEY.change} busyLabel={OWNER_KEY.changing} busy={busy} />
    </form>
  );
}

export function OwnerKeySection() {
  const { spentResetCodeIn } = useLibraryDatabase();
  const [ownerKey, setOwnerKey] = useState<string | null>(null);
  const close = useCallback(() => {
    setOwnerKey(null);
  }, []);

  return (
    <SettingsSection id={OWNER_KEY_LINK.id} title={OWNER_KEY.title} intro={OWNER_KEY.note}>
      {ownerKey === null ? (
        <>
          {spentResetCodeIn === null ? null : (
            <div className="sec imp-notice">
              <p>{SPENT_RESET_CODE[spentResetCodeIn]}</p>
            </div>
          )}
          <ChangeOwnerKeyForm issued={setOwnerKey} />
          <SignOutAll />
        </>
      ) : (
        <OwnerKeyReveal
          value={ownerKey}
          title={OWNER_KEY.changed}
          heading="h3"
          className="reveal-title"
          label={OWNER_KEY.activate}
          done={close}
        />
      )}
    </SettingsSection>
  );
}
