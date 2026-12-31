import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { useCallback, useRef, useState } from "react";

import type { PasskeyList } from "../../../src/core/contract/passkey-wire.ts";
import { PASSKEY } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import type { Loaded } from "../base/loaded.ts";
import { ageLabel } from "../base/saved-label.ts";
import { useToday } from "../base/today.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { Alert } from "../kit/Alert.tsx";
import { SETTING_H3, SETTING_NAME, SETTING_NOTE } from "../kit/SettingParts.tsx";
import { QUIET_BUTTON } from "../kit/SwapButton.tsx";
import { PasskeyAdd } from "./PasskeyAdd.tsx";
import { PasskeyRemoval } from "./PasskeyRemoval.tsx";

type Passkey = PasskeyList["passkeys"][number];

function RemoveButton({
  name,
  focused,
  ask,
}: Readonly<{ name: string; focused: boolean; ask: () => void }>) {
  const button = useRef<HTMLButtonElement>(null);
  useFocusOnMount(button, focused);

  return (
    <button
      ref={button}
      type="button"
      className={QUIET_BUTTON}
      aria-label={filled(PASSKEY.removeNamed, { name })}
      onClick={ask}
    >
      {PASSKEY.remove}
    </button>
  );
}

function Row({
  passkey,
  removed,
  changed,
}: Readonly<{
  passkey: Passkey;
  removed: () => Promise<void>;
  changed: () => Promise<void>;
}>) {
  const [question, setQuestion] = useState<"none" | "asked" | "cancelled">("none");
  const now = useToday();
  const { id, name, origin, createdAt } = passkey;
  const ask = useCallback(() => {
    setQuestion("asked");
  }, []);
  const cancel = useCallback(() => {
    setQuestion("cancelled");
  }, []);

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-s5 py-s2">
      <div className="min-w-0 flex-1 basis-[14rem]">
        <p className={`m-0 wrap-anywhere ${SETTING_NAME}`}>
          <bdi>{name}</bdi>
        </p>
        <p className={SETTING_NOTE}>{filled(PASSKEY.added, { when: ageLabel(createdAt, now) })}</p>
        {origin === location.origin ? null : (
          <p className={`${SETTING_NOTE} wrap-anywhere`}>
            {filled(PASSKEY.worksAt, { host: new URL(origin).host })}
          </p>
        )}
      </div>
      {question === "asked" ? (
        <div className="mt-s3 mb-s2 w-full">
          <PasskeyRemoval
            id={id}
            name={name}
            removed={removed}
            unconfirmed={changed}
            cancel={cancel}
          />
        </div>
      ) : (
        <RemoveButton name={name} focused={question === "cancelled"} ask={ask} />
      )}
    </li>
  );
}

function Adding({ usable, added }: Readonly<{ usable: boolean; added: () => Promise<void> }>) {
  if (!usable || !isSecureContext) return <p className={SETTING_NOTE}>{PASSKEY.nowhere}</p>;

  return browserSupportsWebAuthn() ? (
    <PasskeyAdd added={added} />
  ) : (
    <p className={SETTING_NOTE}>{PASSKEY.unsupported}</p>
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
        <>
          {list.view.passkeys.length === 0 ? null : (
            <ul className="m-0 list-none p-0">
              {list.view.passkeys.map((passkey) => (
                <Row key={passkey.id} passkey={passkey} removed={removed} changed={changed} />
              ))}
            </ul>
          )}
          <Adding usable={list.view.usable} added={changed} />
        </>
      )}
    </div>
  );
}
