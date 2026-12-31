import { useCallback, useState } from "react";

import type { PasskeyList } from "../../../src/core/contract/passkey-wire.ts";
import { OWNER_KEY, SETTINGS, SPENT_RESET_CODE } from "../base/access-text.ts";
import { settled, viewOf } from "../base/loaded.ts";
import type { Loaded } from "../base/loaded.ts";
import { useLibraryDatabase } from "../data/database-context.ts";
import { fetchPasskeys } from "../data/passkey-api.ts";
import { PROBLEM_CLASS } from "../kit/form-class.ts";
import { OwnerKeyReveal } from "../kit/OwnerKeyReveal.tsx";
import { Part } from "../kit/SettingParts.tsx";
import { SignOutAll } from "./AccessActions.tsx";
import { ChangeOwnerKeyForm } from "./ChangeOwnerKeyForm.tsx";
import { PasskeyPart } from "./PasskeyPart.tsx";
import { ownerKeyState } from "./setting-state.ts";
import type { SettingState } from "./setting-state.ts";
import { SettingsSection } from "./SettingsSection.tsx";

type Passkeys = Loaded<PasskeyList>;

function useOwnerKeyState(list: Passkeys | undefined): SettingState | null {
  const { spentResetCodeIn } = useLibraryDatabase();

  return list === undefined
    ? null
    : ownerKeyState(spentResetCodeIn, viewOf(list)?.passkeys.length ?? null);
}

function SpentResetCode() {
  const { spentResetCodeIn } = useLibraryDatabase();

  return spentResetCodeIn === null ? null : (
    <p className={PROBLEM_CLASS}>{SPENT_RESET_CODE[spentResetCodeIn]}</p>
  );
}

export function OwnerKeySection({ passkeys }: Readonly<{ passkeys: Passkeys | undefined }>) {
  const [ownerKey, setOwnerKey] = useState<string | null>(null);
  const [reread, setReread] = useState<Passkeys>();
  const list = reread ?? passkeys;
  const read = useCallback(async () => {
    setReread(await settled(fetchPasskeys, new AbortController().signal));
  }, []);
  const close = useCallback(() => {
    setOwnerKey(null);
    void read();
  }, [read]);

  return (
    <SettingsSection id="owner-key" state={useOwnerKeyState(list)} pending={false}>
      <SpentResetCode />
      {ownerKey === null ? (
        <>
          {list === undefined ? null : <PasskeyPart list={list} changed={read} />}
          <Part name={OWNER_KEY.changed}>
            <p>{OWNER_KEY.note}</p>
            <ChangeOwnerKeyForm issued={setOwnerKey} />
          </Part>
          <Part name={SETTINGS.sessions}>
            <div>
              <SignOutAll />
            </div>
          </Part>
        </>
      ) : (
        <OwnerKeyReveal
          key={ownerKey}
          value={ownerKey}
          title={OWNER_KEY.changed}
          place="setting"
          label={OWNER_KEY.activate}
          done={close}
        />
      )}
    </SettingsSection>
  );
}
