import { useCallback, useRef } from "react";

import { PASSKEY_NAME_MAX } from "../../../src/core/contract/passkey-wire.ts";
import { PASSKEY, SETTINGS } from "../base/access-text.ts";
import { SAVING_LABEL } from "../base/text.ts";
import { useEscape, useField, useFocusOnMount, useSubmit } from "../base/use-form.ts";
import { renamePasskey } from "../data/passkey-api.ts";
import { FormField } from "../kit/FormField.tsx";
import { SendingContext } from "../kit/sending-context.ts";
import { SETTING_ACTIONS, SETTING_FORM } from "../kit/SettingParts.tsx";
import { QUIET_BUTTON, SwapButton } from "../kit/SwapButton.tsx";

const NAME = {
  name: "passkey-name",
  type: "text",
  autoComplete: "off",
  required: true,
  maxLength: PASSKEY_NAME_MAX,
} as const;

export function PasskeyRename({
  id,
  name,
  renamed,
  unconfirmed,
  cancel,
}: Readonly<{
  id: number;
  name: string;
  renamed: () => Promise<void>;
  unconfirmed: () => Promise<void>;
  cancel: () => void;
}>) {
  const form = useRef<HTMLFormElement>(null);
  const field = useField(name);
  const { value, fail } = field;
  const run = useCallback(async () => {
    fail(null);
    if (value.trim() === "") {
      fail(PASSKEY.nameWrong);
      return;
    }
    if ((await renamePasskey(id, value)).kind === "ok") {
      await renamed();
      return;
    }

    fail(PASSKEY.renameFailed);
    await unconfirmed();
  }, [fail, id, renamed, unconfirmed, value]);
  const { busy, onSubmit } = useSubmit(run);
  useFocusOnMount(field.ref);
  useEscape(cancel, form, !busy);

  return (
    <form ref={form} className={SETTING_FORM} method="post" onSubmit={onSubmit}>
      <SendingContext value={busy}>
        <FormField field={field} label={PASSKEY.name} kind={NAME} />
      </SendingContext>
      <div className={SETTING_ACTIONS}>
        <SwapButton
          label={PASSKEY.renameSave}
          busyLabel={SAVING_LABEL}
          busy={busy}
          tone="outlined"
        />
        <button
          type="button"
          className={QUIET_BUTTON}
          aria-disabled={busy ? true : undefined}
          onClick={busy ? undefined : cancel}
        >
          {SETTINGS.cancel}
        </button>
      </div>
    </form>
  );
}
