import { useCallback, useRef } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import type { Passkey } from "../../../src/core/contract/passkey-wire.ts";
import { LOGIN, OWNER_KEY, PASSKEY } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import { useEscape, useField, useFocusOnMount } from "../base/use-form.ts";
import { removePasskey } from "../data/passkey-api.ts";
import type { OwnerSays } from "../data/passkey-api.ts";
import { Answers } from "../kit/ConfirmAction.tsx";
import { OwnerKeyField, UsernameHint, useOwnerKeyVisibility } from "../kit/OwnerKeyField.tsx";
import { SendingContext } from "../kit/sending-context.ts";
import { SETTING_FORM } from "../kit/SettingParts.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";
import { useOwnerSays } from "./use-owner-says.ts";

type Refusal = Exclude<Awaited<ReturnType<typeof removePasskey>>["kind"], "ok">;

const PROBLEMS: Readonly<Partial<Record<Refusal, string>>> = {
  "wrong-owner-key": OWNER_KEY.currentWrong,
  "owner-key-changed": LOGIN.changed,
  "passkey-refused": PASSKEY.notConfirmed,
  stopped: PASSKEY.notConfirmed,
  failed: PASSKEY.removeUnconfirmed,
};

export function PasskeyRemoval({
  passkey,
  rpId,
  known,
  removed,
  unconfirmed,
  cancel,
}: Readonly<{
  passkey: Passkey;
  rpId: string | undefined;
  known: boolean;
  removed: () => Promise<void>;
  unconfirmed: () => Promise<void>;
  cancel: () => void;
}>) {
  const form = useRef<HTMLFormElement>(null);
  const key = useField();
  const { fail } = key;
  const { shown, toggle, hide } = useOwnerKeyVisibility();
  const remove = useCallback(
    async (owner: OwnerSays) => {
      fail(null);
      const { kind } = await removePasskey(passkey, rpId, owner);

      if (kind === "ok") {
        await removed();
        return;
      }

      hide();
      fail(PROBLEMS[kind] ?? PASSKEY.notRemoved);

      if (kind === "failed") await unconfirmed();
    },
    [fail, hide, passkey, removed, rpId, unconfirmed],
  );
  const { busy, asking, onSubmit, withPasskey } = useOwnerSays(key, remove);
  const pending = busy || asking;
  useFocusOnMount(key.ref);
  useEscape(cancel, form, !pending);

  return (
    <form ref={form} className={SETTING_FORM} method="post" onSubmit={onSubmit}>
      <p className="m-0 text-body wrap-anywhere">
        {filled(PASSKEY.removeAsk, { name: passkey.name })}
      </p>
      <SendingContext value={pending}>
        <UsernameHint />
        <OwnerKeyField field={key} label={OWNER_KEY.title} shown={shown} toggle={toggle} />
      </SendingContext>
      <Answers
        label={PASSKEY.removeConfirm}
        busyLabel={PASSKEY.removing}
        pending={pending}
        cancel={pending ? NOTHING : cancel}
      />
      {known ? (
        <div>
          <SwapButton
            type="button"
            label={PASSKEY.otherWay}
            busyLabel={PASSKEY.asking}
            busy={asking}
            blocked={busy}
            tone="quiet"
            onClick={withPasskey}
          />
        </div>
      ) : null}
    </form>
  );
}
