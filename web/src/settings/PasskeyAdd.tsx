import { useCallback, useEffect, useState } from "react";

import { OWNER_KEY, PASSKEY } from "../base/access-text.ts";
import { useField } from "../base/use-form.ts";
import { addPasskey } from "../data/passkey-api.ts";
import type { OwnerSays } from "../data/passkey-api.ts";
import { browserCan } from "../data/passkey-browser.ts";
import { OwnerKeyField, UsernameHint, useOwnerKeyVisibility } from "../kit/OwnerKeyField.tsx";
import { SendingContext } from "../kit/sending-context.ts";
import { SETTING_ACTIONS, SETTING_FORM, SETTING_NOTE } from "../kit/SettingParts.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";
import { useOwnerSays } from "./use-owner-says.ts";

type Refusal = Exclude<Awaited<ReturnType<typeof addPasskey>>["kind"], "ok">;

const PROBLEMS: Readonly<Partial<Record<Refusal, string>>> = {
  "wrong-owner-key": OWNER_KEY.currentWrong,
  "passkey-elsewhere": PASSKEY.nowhere,
  already: PASSKEY.already,
  stopped: PASSKEY.cancelled,
  failed: PASSKEY.addUnconfirmed,
  "not-stored": PASSKEY.addRefused,
  "passkey-refused": PASSKEY.notConfirmed,
};

function NoOwnStore() {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const look = async () => {
      setMissing((await browserCan("passkeyPlatformAuthenticator")) === false);
    };
    void look();
  }, []);

  return missing ? <p className={SETTING_NOTE}>{PASSKEY.noOwnStore}</p> : null;
}

export function PasskeyAdd({
  known,
  added,
}: Readonly<{ known: boolean; added: () => Promise<void> }>) {
  const key = useField();
  const { clear, fail } = key;
  const { shown, toggle, hide } = useOwnerKeyVisibility();
  const add = useCallback(
    async (owner: OwnerSays) => {
      fail(null);
      const { kind } = await addPasskey(owner);
      hide();

      if (kind === "ok") clear();
      else fail(PROBLEMS[kind] ?? PASSKEY.notAdded);

      if (kind === "ok" || kind === "failed") await added();
    },
    [added, clear, fail, hide],
  );
  const { busy, asking, onSubmit, withPasskey } = useOwnerSays(key, add);

  return (
    <form className={SETTING_FORM} method="post" onSubmit={onSubmit}>
      <NoOwnStore />
      <SendingContext value={busy || asking}>
        <UsernameHint />
        <OwnerKeyField field={key} label={OWNER_KEY.title} shown={shown} toggle={toggle} />
      </SendingContext>
      <div className={SETTING_ACTIONS}>
        <SwapButton
          label={PASSKEY.add}
          busyLabel={PASSKEY.adding}
          busy={busy}
          blocked={asking}
          tone="outlined"
        />
        {known ? (
          <SwapButton
            type="button"
            label={PASSKEY.otherWay}
            busyLabel={PASSKEY.asking}
            busy={asking}
            blocked={busy}
            tone="quiet"
            onClick={withPasskey}
          />
        ) : null}
      </div>
    </form>
  );
}
