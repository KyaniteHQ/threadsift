import { useCallback, useState } from "react";

import type { PasskeyList } from "../../../src/core/contract/passkey-wire.ts";
import { OWNER_KEY, SPENT_RESET_CODE } from "../base/access-text.ts";
import { settled } from "../base/loaded.ts";
import type { Loaded } from "../base/loaded.ts";
import { useReadAgain } from "../base/seen-again.ts";
import { ownerKeyException } from "../base/setting-exceptions.ts";
import { useTicket } from "../base/use-ticket.ts";
import { useLibraryDatabase } from "../data/database-context.ts";
import { fetchPasskeys } from "../data/passkey-api.ts";
import { OwnerKeyReveal } from "../kit/OwnerKeyReveal.tsx";
import { SETTING_H3, SETTING_PROBLEM } from "../kit/SettingParts.tsx";
import { SignOutAll } from "./AccessActions.tsx";
import { ChangeOwnerKeyForm } from "./ChangeOwnerKeyForm.tsx";
import { SettingException } from "./LoadedSection.tsx";
import { PasskeyPart } from "./PasskeyPart.tsx";
import { SettingsSection } from "./SettingsSection.tsx";

function SpentResetCode() {
  const { spentResetCodeIn } = useLibraryDatabase();

  return (
    <>
      <SettingException exception={ownerKeyException(spentResetCodeIn)} />
      {spentResetCodeIn === null ? null : (
        <p className={SETTING_PROBLEM}>{SPENT_RESET_CODE[spentResetCodeIn]}</p>
      )}
    </>
  );
}

type Passkeys = Loaded<PasskeyList>;

export function OwnerKeySection({ passkeys }: Readonly<{ passkeys: Passkeys | undefined }>) {
  const [ownerKey, setOwnerKey] = useState<string | null>(null);
  const [reread, setReread] = useState<Passkeys>();
  const list = reread ?? passkeys;
  const ticket = useTicket();
  const read = useCallback(async () => {
    const signal = ticket.take();
    const answer = await settled(fetchPasskeys, signal);

    if (!signal.aborted) setReread(answer);
  }, [ticket]);
  const seenAgain = useCallback(() => {
    const signal = ticket.take();

    void settled(fetchPasskeys, signal).then((answer) => {
      if (!signal.aborted && answer.kind === "ready") setReread(answer);

      return null;
    });
  }, [ticket]);

  useReadAgain(seenAgain);

  const close = useCallback(() => {
    setOwnerKey(null);
    void read();
  }, [read]);

  return (
    <SettingsSection id="owner-key" help={OWNER_KEY.note}>
      <SpentResetCode />
      {ownerKey === null ? (
        <>
          <ChangeOwnerKeyForm issued={setOwnerKey} />
          <SignOutAll />
          {list === undefined ? null : <PasskeyPart list={list} changed={read} />}
        </>
      ) : (
        <OwnerKeyReveal
          key={ownerKey}
          value={ownerKey}
          title={OWNER_KEY.changed}
          heading="h3"
          className={SETTING_H3}
          label={OWNER_KEY.activate}
          done={close}
        />
      )}
    </SettingsSection>
  );
}
