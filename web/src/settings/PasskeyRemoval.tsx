import { useCallback, useRef } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { OWNER_KEY, PASSKEY } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import { useEscape, useField, useFocusOnMount, useSubmit } from "../base/use-form.ts";
import { removePasskey } from "../data/passkey-api.ts";
import { OwnerKeyField, UsernameHint, useOwnerKeyVisibility } from "../kit/OwnerKeyField.tsx";
import { SendingContext } from "../kit/sending-context.ts";
import { SETTING_FORM } from "../kit/SettingParts.tsx";
import { Answers } from "./ConfirmAccessAction.tsx";

export function PasskeyRemoval({
  id,
  name,
  removed,
  cancel,
}: Readonly<{
  id: number;
  name: string;
  removed: () => Promise<void>;
  cancel: () => void;
}>) {
  const form = useRef<HTMLFormElement>(null);
  const key = useField();
  const { shown, toggle, hide } = useOwnerKeyVisibility();
  const run = useCallback(async () => {
    key.fail(null);
    const { kind } = await removePasskey(id, key.value);

    if (kind === "ok") {
      await removed();
      return;
    }

    hide();
    key.fail(kind === "wrong-owner-key" ? OWNER_KEY.currentWrong : PASSKEY.removeUnconfirmed);
  }, [hide, id, key, removed]);
  const { busy, onSubmit } = useSubmit(run);
  useFocusOnMount(key.ref);
  useEscape(cancel, form, !busy);

  return (
    <form ref={form} className={SETTING_FORM} method="post" onSubmit={onSubmit}>
      <p className="m-0 text-body wrap-anywhere">{filled(PASSKEY.removeAsk, { name })}</p>
      <SendingContext value={busy}>
        <UsernameHint />
        <OwnerKeyField field={key} label={OWNER_KEY.title} shown={shown} toggle={toggle} />
      </SendingContext>
      <Answers
        label={PASSKEY.removeConfirm}
        busyLabel={PASSKEY.removing}
        pending={busy}
        cancel={busy ? NOTHING : cancel}
      />
    </form>
  );
}
