import { useCallback } from "react";

import { OWNER_KEY } from "../base/access-text.ts";
import { useField, useSubmit } from "../base/use-form.ts";
import { changeOwnerKey } from "../data/access-api.ts";
import { FORM_CLASS } from "../kit/form-class.ts";
import { OwnerKeyField, UsernameHint, useOwnerKeyVisibility } from "../kit/OwnerKeyField.tsx";
import { SendingContext } from "../kit/sending-context.ts";
import { SwapButton } from "../kit/SwapButton.tsx";

export function ChangeOwnerKeyForm({ issued }: Readonly<{ issued: (key: string) => void }>) {
  const current = useField();
  const { shown, toggle, hide } = useOwnerKeyVisibility();

  const run = useCallback(async () => {
    current.fail(null);
    const result = await changeOwnerKey(current.value);

    if (result.kind === "ok") {
      issued(result.ownerKey);
      return;
    }

    hide();
    current.fail(result.kind === "wrong-owner-key" ? OWNER_KEY.currentWrong : OWNER_KEY.failed);
  }, [current, hide, issued]);
  const { busy, onSubmit } = useSubmit(run);

  return (
    <form className={FORM_CLASS} method="post" onSubmit={onSubmit}>
      <SendingContext value={busy}>
        <UsernameHint />
        <OwnerKeyField field={current} label={OWNER_KEY.current} shown={shown} toggle={toggle} />
      </SendingContext>
      <div>
        <SwapButton
          label={OWNER_KEY.change}
          busyLabel={OWNER_KEY.changing}
          busy={busy}
          tone="plain"
        />
      </div>
    </form>
  );
}
