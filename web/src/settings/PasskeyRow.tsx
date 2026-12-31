import { useCallback, useRef, useState } from "react";

import { passkeyProvider } from "../../../src/core/contract/passkey-providers.ts";
import type { Passkey } from "../../../src/core/contract/passkey-wire.ts";
import { PASSKEY } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import { ageLabel } from "../base/saved-label.ts";
import { useToday } from "../base/today.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { Icon } from "../kit/Icon.tsx";
import { SETTING_ACTIONS, SETTING_NAME, SETTING_NOTE } from "../kit/SettingParts.tsx";
import { QUIET_BUTTON } from "../kit/SwapButton.tsx";
import { PROVIDER_ICONS } from "./passkey-icons.ts";
import { PasskeyRemoval } from "./PasskeyRemoval.tsx";
import { PasskeyRename } from "./PasskeyRename.tsx";

type Open = "none" | "removing" | "renaming";

function ProviderIcon({ aaguid }: Readonly<{ aaguid: string | null }>) {
  const provider = passkeyProvider(aaguid);
  const picture = provider === undefined ? undefined : PROVIDER_ICONS[provider];

  return (
    <span className="passkey-icon" data-picture={picture === undefined ? undefined : ""}>
      {picture === undefined ? (
        <Icon name="key" className="ic" />
      ) : (
        <img src={picture} alt="" width={20} height={20} />
      )}
    </span>
  );
}

const OPENERS = {
  renaming: { label: PASSKEY.rename, named: PASSKEY.renameNamed },
  removing: { label: PASSKEY.remove, named: PASSKEY.removeNamed },
} as const;

function OpenButton({
  opens,
  name,
  focused,
  show,
}: Readonly<{
  opens: keyof typeof OPENERS;
  name: string;
  focused: boolean;
  show: (opens: Open) => void;
}>) {
  const button = useRef<HTMLButtonElement>(null);
  useFocusOnMount(button, focused);
  const open = useCallback(() => {
    show(opens);
  }, [opens, show]);
  const { label, named } = OPENERS[opens];

  return (
    <button
      ref={button}
      type="button"
      className={QUIET_BUTTON}
      aria-label={filled(named, { name })}
      onClick={open}
    >
      {label}
    </button>
  );
}

function storedText({ backedUp, deviceType }: Passkey): string | null {
  if (backedUp === true) return PASSKEY.synced;

  return deviceType === "singleDevice" ? PASSKEY.oneDevice : null;
}

function Facts({ passkey }: Readonly<{ passkey: Passkey }>) {
  const now = useToday();
  const { name, origin, createdAt, lastUsedAt } = passkey;
  const dates = [
    filled(PASSKEY.added, { when: ageLabel(createdAt, now) }),
    ...(lastUsedAt === null ? [] : [filled(PASSKEY.used, { when: ageLabel(lastUsedAt, now) })]),
  ];
  const stored = storedText(passkey);

  return (
    <div className="min-w-0 flex-1">
      <p className={`m-0 wrap-anywhere ${SETTING_NAME}`}>
        <bdi>{name}</bdi>
      </p>
      <p className={SETTING_NOTE}>{dates.join(", ")}</p>
      {stored === null ? null : <p className={SETTING_NOTE}>{stored}</p>}
      {origin === location.origin ? null : (
        <p className={`${SETTING_NOTE} wrap-anywhere`}>
          {filled(PASSKEY.worksAt, { host: new URL(origin).host })}
        </p>
      )}
    </div>
  );
}

export function PasskeyRow({
  passkey,
  rpId,
  known,
  removed,
  changed,
}: Readonly<{
  passkey: Passkey;
  rpId: string | undefined;
  known: boolean;
  removed: () => Promise<void>;
  changed: () => Promise<void>;
}>) {
  const [open, setOpen] = useState<Open>("none");
  const [closed, setClosed] = useState<Open>("none");
  const { id, name } = passkey;
  const show = useCallback((next: Open) => {
    setOpen((current) => {
      setClosed(current);
      return next;
    });
  }, []);
  const close = useCallback(() => {
    show("none");
  }, [show]);
  const renamed = useCallback(async () => {
    await changed();
    close();
  }, [changed, close]);

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-s5 py-s2">
      <div className="flex min-w-0 flex-1 basis-[14rem] items-start gap-x-s3">
        <ProviderIcon aaguid={passkey.aaguid} />
        <Facts passkey={passkey} />
      </div>
      {open === "none" ? (
        <div className={SETTING_ACTIONS}>
          <OpenButton opens="renaming" name={name} focused={closed === "renaming"} show={show} />
          <OpenButton opens="removing" name={name} focused={closed === "removing"} show={show} />
        </div>
      ) : (
        <div className="mt-s3 mb-s2 w-full">
          {open === "removing" ? (
            <PasskeyRemoval
              passkey={passkey}
              rpId={rpId}
              known={known}
              removed={removed}
              unconfirmed={changed}
              cancel={close}
            />
          ) : (
            <PasskeyRename
              id={id}
              name={name}
              renamed={renamed}
              unconfirmed={changed}
              cancel={close}
            />
          )}
        </div>
      )}
    </li>
  );
}
