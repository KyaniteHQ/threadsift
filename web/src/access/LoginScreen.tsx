import { browserSupportsWebAuthn } from "@simplewebauthn/browser";

import { LOGIN, OWNER_KEY } from "../base/access-text.ts";
import { RESET_PATH } from "../base/address.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { AuthShell, DoorTitle } from "../kit/AuthShell.tsx";
import { FORM_LINK_CLASS } from "../kit/button-class.ts";
import { FORM_CLASS } from "../kit/form-class.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { OwnerKeyField, UsernameHint } from "../kit/OwnerKeyField.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";
import { PasskeySignIn } from "./PasskeySignIn.tsx";
import { useLogin } from "./use-login.ts";

export function LoginScreen({
  signedIn,
  notice,
  passkey,
}: Readonly<{
  passkey: boolean;
  signedIn: () => void;
  notice: string | undefined;
}>) {
  const { key, visibility, busy, onSubmit } = useLogin(signedIn);
  const offered = passkey && browserSupportsWebAuthn();
  useFocusOnMount(key.ref, !offered);

  return (
    <AuthShell>
      <div className={FORM_CLASS}>
        <DoorTitle>{LOGIN.heading}</DoorTitle>
        {notice === undefined ? null : <p>{notice}</p>}
        <SettledAnnouncement text={notice ?? ""} />
        {offered ? <PasskeySignIn signedIn={signedIn} /> : null}
        <form
          className={`${FORM_CLASS} ${offered ? "mt-6" : ""}`}
          method="post"
          onSubmit={onSubmit}
        >
          <UsernameHint />
          <OwnerKeyField
            field={key}
            label={OWNER_KEY.title}
            shown={visibility.shown}
            toggle={visibility.toggle}
          />
          <SwapButton
            label={LOGIN.signIn}
            busyLabel={LOGIN.signingIn}
            busy={busy}
            tone={offered ? "plain" : "main"}
          />
        </form>
        <InternalLink className={FORM_LINK_CLASS} to={RESET_PATH}>
          {LOGIN.lost}
        </InternalLink>
      </div>
    </AuthShell>
  );
}
