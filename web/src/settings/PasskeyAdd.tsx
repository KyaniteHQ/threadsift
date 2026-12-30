import { useCallback } from "react";

import { PASSKEY_NAME_MAX } from "../../../src/core/contract/passkey-wire.ts";
import { OWNER_KEY, PASSKEY } from "../base/access-text.ts";
import { useField, useSubmit } from "../base/use-form.ts";
import { addPasskey } from "../data/passkey-api.ts";
import { FormField } from "../kit/FormField.tsx";
import { OwnerKeyField, UsernameHint, useOwnerKeyVisibility } from "../kit/OwnerKeyField.tsx";
import { SendingContext } from "../kit/sending-context.ts";
import { SETTING_FORM } from "../kit/SettingParts.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";

const NAME = {
  name: "passkey-name",
  type: "text",
  autoComplete: "off",
  required: true,
  maxLength: PASSKEY_NAME_MAX,
} as const;

type Refusal = Exclude<Awaited<ReturnType<typeof addPasskey>>["kind"], "ok" | "name-wrong">;

const PROBLEMS: Readonly<Partial<Record<Refusal, string>>> = {
  "wrong-owner-key": OWNER_KEY.currentWrong,
  "passkey-elsewhere": PASSKEY.nowhere,
  already: PASSKEY.already,
  stopped: PASSKEY.cancelled,
  failed: PASSKEY.addUnconfirmed,
};

export function PasskeyAdd({ added }: Readonly<{ added: () => Promise<void> }>) {
  const name = useField();
  const key = useField();
  const { shown, toggle, hide } = useOwnerKeyVisibility();
  const run = useCallback(async () => {
    name.fail(null);
    key.fail(null);
    const { kind } = await addPasskey(name.value, key.value);

    if (kind === "name-wrong") {
      name.fail(PASSKEY.nameWrong);
      return;
    }

    hide();

    if (kind === "ok") {
      name.clear();
      key.clear();
    } else {
      key.fail(PROBLEMS[kind] ?? PASSKEY.addRefused);
    }

    if (kind === "ok" || kind === "failed") await added();
  }, [added, hide, key, name]);
  const { busy, onSubmit } = useSubmit(run);

  return (
    <form className={SETTING_FORM} method="post" onSubmit={onSubmit}>
      <SendingContext value={busy}>
        <UsernameHint />
        <FormField field={name} label={PASSKEY.name} kind={NAME} />
        <OwnerKeyField field={key} label={OWNER_KEY.title} shown={shown} toggle={toggle} />
      </SendingContext>
      <div>
        <SwapButton label={PASSKEY.add} busyLabel={PASSKEY.adding} busy={busy} tone="outlined" />
      </div>
    </form>
  );
}
