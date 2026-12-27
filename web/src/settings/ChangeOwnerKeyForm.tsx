import { useCallback, useState } from "react";

import { OWNER_KEY } from "../base/access-text.ts";
import { useField, useSubmit } from "../base/use-form.ts";
import { changeOwnerKey } from "../data/access-api.ts";
import { OwnerKeyField, UsernameHint, useOwnerKeyVisibility } from "../kit/OwnerKeyField.tsx";
import { SendingContext } from "../kit/sending-context.ts";
import { SETTING_FORM, SETTING_NOTE, SETTING_PROBLEM } from "../kit/SettingParts.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";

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

  return (
    <>
      {needsReset ? (
        <div className={SETTING_FORM}>
          <p className={SETTING_PROBLEM}>{OWNER_KEY.needsReset}</p>
          <p className={SETTING_NOTE}>{OWNER_KEY.resetAfterSignOut}</p>
        </div>
      ) : (
        <form className={SETTING_FORM} method="post" onSubmit={onSubmit}>
          <SendingContext value={busy}>
            <UsernameHint />
            <OwnerKeyField
              field={current}
              label={OWNER_KEY.current}
              shown={shown}
              toggle={toggle}
            />
          </SendingContext>
          <div>
            <SwapButton label={OWNER_KEY.change} busyLabel={OWNER_KEY.changing} busy={busy} />
          </div>
        </form>
      )}
      <SettledAnnouncement text={needsReset ? OWNER_KEY.needsReset : ""} />
    </>
  );
}
