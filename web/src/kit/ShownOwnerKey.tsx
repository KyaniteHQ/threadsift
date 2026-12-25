import { useId } from "react";

import { OWNER_KEY } from "../base/access-text.ts";
import { useInSetting } from "../base/setting-context.ts";
import { CopyableSecret } from "./CopyableSecret.tsx";
import { UsernameHint } from "./OwnerKeyField.tsx";

function NewOwnerKeyFields({ value }: Readonly<{ value: string }>) {
  return (
    <>
      <UsernameHint />
      <input
        type="password"
        className="vh"
        name="new-owner-key"
        autoComplete="new-password"
        tabIndex={-1}
        aria-hidden="true"
        defaultValue={value}
      />
    </>
  );
}

export function ShownOwnerKey({ value }: Readonly<{ value: string }>) {
  const helpId = useId();
  const inSetting = useInSetting();

  return (
    <>
      <p id={helpId} className={inSetting ? undefined : "fld-help"}>
        {OWNER_KEY.save}
      </p>
      <NewOwnerKeyFields value={value} />
      <CopyableSecret
        value={value}
        label={OWNER_KEY.title}
        helpId={helpId}
        copyError={OWNER_KEY.copyFailed}
      />
    </>
  );
}
