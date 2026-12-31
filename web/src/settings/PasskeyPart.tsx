import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { useCallback, useRef, useState } from "react";

import type { PasskeyList } from "../../../src/core/contract/passkey-wire.ts";
import { PASSKEY } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import type { Loaded } from "../base/loaded.ts";
import { ageLabel } from "../base/saved-label.ts";
import { Alert } from "../kit/Alert.tsx";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { LINE_CLASS, NOTE_CLASS } from "../kit/form-class.ts";
import { Part } from "../kit/SettingParts.tsx";
import { useInlineForm } from "../kit/use-inline-form.ts";
import { PasskeyAdd } from "./PasskeyAdd.tsx";
import { PasskeyRemoval } from "./PasskeyRemoval.tsx";

type Passkey = PasskeyList["passkeys"][number];

function Row({
  passkey,
  removed,
  changed,
}: Readonly<{
  passkey: Passkey;
  removed: () => Promise<void>;
  changed: () => Promise<void>;
}>) {
  const removal = useInlineForm();
  const [now] = useState(Date.now);
  const { id, name, origin, createdAt } = passkey;

  return (
    <li className={LINE_CLASS}>
      <div className="min-w-0 flex-1 basis-field">
        <p className="font-ctl wrap-anywhere">
          <bdi>{name}</bdi>
        </p>
        <p className={`${NOTE_CLASS} wrap-anywhere`}>
          {filled(PASSKEY.added, { when: ageLabel(createdAt, now) })}
          {origin === location.origin
            ? null
            : `. ${filled(PASSKEY.worksAt, { host: new URL(origin).host })}`}
        </p>
      </div>
      {removal.shown ? (
        <PasskeyRemoval
          id={id}
          name={name}
          removed={removed}
          unconfirmed={changed}
          cancel={removal.close}
        />
      ) : (
        <button
          ref={removal.opener}
          type="button"
          className={TEXT_BUTTON_CLASS}
          aria-label={filled(PASSKEY.removeNamed, { name })}
          onClick={removal.show}
        >
          {PASSKEY.remove}
        </button>
      )}
    </li>
  );
}

function Adding({ usable, added }: Readonly<{ usable: boolean; added: () => Promise<void> }>) {
  if (!usable || !isSecureContext) return <p className={NOTE_CLASS}>{PASSKEY.nowhere}</p>;

  return browserSupportsWebAuthn() ? (
    <PasskeyAdd added={added} />
  ) : (
    <p className={NOTE_CLASS}>{PASSKEY.unsupported}</p>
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
    <Part name={PASSKEY.title} headingRef={heading}>
      <p>{PASSKEY.help}</p>
      {list.kind === "failed" ? (
        <Alert text={PASSKEY.listFailed} />
      ) : (
        <>
          {list.view.passkeys.length === 0 ? null : (
            <ul role="list">
              {list.view.passkeys.map((passkey) => (
                <Row key={passkey.id} passkey={passkey} removed={removed} changed={changed} />
              ))}
            </ul>
          )}
          <Adding usable={list.view.usable} added={changed} />
        </>
      )}
    </Part>
  );
}
