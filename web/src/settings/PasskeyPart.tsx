import { useCallback, useRef } from "react";

import type { PasskeyList } from "../../../src/core/contract/passkey-wire.ts";
import { PASSKEY } from "../base/access-text.ts";
import type { Loaded } from "../base/loaded.ts";
import { siteHere } from "../data/passkey-api.ts";
import { supportsPasskeys } from "../data/passkey-browser.ts";
import { Alert } from "../kit/Alert.tsx";
import { SETTING_H3, SETTING_NOTE } from "../kit/SettingParts.tsx";
import { PasskeyAdd } from "./PasskeyAdd.tsx";
import { PasskeyRow } from "./PasskeyRow.tsx";

function Passkeys({
  list,
  changed,
  removed,
}: Readonly<{
  list: PasskeyList;
  changed: () => Promise<void>;
  removed: () => Promise<void>;
}>) {
  const { passkeys } = list;
  const site = siteHere(list);
  const works = site !== undefined && isSecureContext;
  const usable = works && supportsPasskeys();
  const hereOnly = passkeys.filter(({ origin }) => origin === site?.origin);
  const known = usable && hereOnly.length > 0;

  return (
    <>
      {passkeys.length === 0 ? (
        <p className={SETTING_NOTE}>{PASSKEY.none}</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {passkeys.map((passkey) => (
            <PasskeyRow
              key={passkey.id}
              passkey={passkey}
              rpId={hereOnly.includes(passkey) ? site?.rpId : undefined}
              known={known}
              removed={removed}
              changed={changed}
            />
          ))}
        </ul>
      )}
      {usable ? (
        <PasskeyAdd known={known} added={changed} />
      ) : (
        <p className={SETTING_NOTE}>{works ? PASSKEY.unsupported : PASSKEY.nowhere}</p>
      )}
    </>
  );
}

export function PasskeyPart({
  list,
  changed,
}: Readonly<{ list: Loaded<PasskeyList>; changed: () => Promise<void> }>) {
  const heading = useRef<HTMLHeadingElement>(null);
  const removed = useCallback(async () => {
    await changed();
    heading.current?.focus();
  }, [changed]);

  return (
    <div className="flex flex-col gap-s3">
      <h3 ref={heading} className={`${SETTING_H3} focus:outline-none`} tabIndex={-1}>
        {PASSKEY.title}
      </h3>
      <p className={SETTING_NOTE}>{PASSKEY.help}</p>
      {list.kind === "failed" ? (
        <Alert text={PASSKEY.listFailed} />
      ) : (
        <Passkeys list={list.view} changed={changed} removed={removed} />
      )}
    </div>
  );
}
