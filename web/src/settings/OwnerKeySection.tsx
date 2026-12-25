import { useCallback, useState } from "react";

import { OWNER_KEY, SPENT_RESET_CODE } from "../base/access-text.ts";
import { ownerKeyException } from "../base/setting-exceptions.ts";
import { useLibraryDatabase } from "../data/database-context.ts";
import { OwnerKeyReveal } from "../kit/OwnerKeyReveal.tsx";
import { SETTING_H3, SETTING_PROBLEM } from "../kit/SettingParts.tsx";
import { SignOutAll } from "./AccessActions.tsx";
import { ChangeOwnerKeyForm } from "./ChangeOwnerKeyForm.tsx";
import { SettingException } from "./LoadedSection.tsx";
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

export function OwnerKeySection() {
  const [ownerKey, setOwnerKey] = useState<string | null>(null);
  const close = useCallback(() => {
    setOwnerKey(null);
  }, []);

  return (
    <SettingsSection id="owner-key" help={OWNER_KEY.note}>
      <SpentResetCode />
      {ownerKey === null ? (
        <>
          <ChangeOwnerKeyForm issued={setOwnerKey} />
          <SignOutAll />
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
