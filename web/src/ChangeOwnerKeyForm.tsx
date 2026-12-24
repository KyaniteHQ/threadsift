import { useCallback, useState } from "react";

import { changeOwnerKey } from "./access-api.ts";
import { OWNER_KEY } from "./access-text.ts";
import { OwnerKeyField, UsernameHint, useOwnerKeyVisibility } from "./OwnerKeyField.tsx";
import { SendingContext } from "./sending-context.ts";
import { SETTING_FORM, SETTING_NOTE, SETTING_PROBLEM } from "./SettingParts.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useField, useSubmit } from "./use-form.ts";

export function ChangeOwnerKeyForm({ issued }: Readonly<{ issued: (key: string) => void }>) {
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
    if (result.kind === "owner-key-required") {
      setNeedsReset(true);
    } else {
      current.fail(result.kind === "wrong-current-key" ? OWNER_KEY.currentWrong : OWNER_KEY.failed);
    }
  }, [current, hide, issued]);
  const { busy, onSubmit } = useSubmit(run);

  return needsReset ? (
    <div className={SETTING_FORM}>
      <output className={SETTING_PROBLEM}>{OWNER_KEY.needsReset}</output>
      <p className={SETTING_NOTE}>{OWNER_KEY.resetAfterSignOut}</p>
    </div>
  ) : (
    <form className={SETTING_FORM} method="post" onSubmit={onSubmit}>
      <SendingContext value={busy}>
        <UsernameHint />
        <OwnerKeyField field={current} label={OWNER_KEY.current} shown={shown} toggle={toggle} />
      </SendingContext>
      <div>
        <SwapButton label={OWNER_KEY.change} busyLabel={OWNER_KEY.changing} busy={busy} />
      </div>
    </form>
  );
}
