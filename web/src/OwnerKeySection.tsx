import { useCallback, useState } from "react";

import { changeOwnerKey } from "./access-api.ts";
import { LOGIN, OWNER_KEY, SETTINGS } from "./access-text.ts";
import { SignOutAll } from "./AccessActions.tsx";
import { CodeText } from "./CodeText.tsx";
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
      <output className="fld-help">
        <CodeText text={LOGIN.needsKey} />
      </output>
      <p className="fld-help">{OWNER_KEY.resetAfterSignOut}</p>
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
  const [ownerKey, setOwnerKey] = useState<string | null>(null);
  const close = useCallback(() => {
    setOwnerKey(null);
  }, []);

  return (
    <SettingsSection id={OWNER_KEY_LINK.id} title={OWNER_KEY.title} intro={OWNER_KEY.note}>
      {ownerKey === null ? (
        <>
          <ChangeOwnerKeyForm issued={setOwnerKey} />
          <SignOutAll />
        </>
      ) : (
        <OwnerKeyReveal
          value={ownerKey}
          title={OWNER_KEY.changed}
          heading="h3"
          className="reveal-title"
          label={SETTINGS.done}
          done={close}
        />
      )}
    </SettingsSection>
  );
}
