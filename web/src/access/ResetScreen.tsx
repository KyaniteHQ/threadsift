import { useCallback, useState } from "react";
import type { ComponentProps } from "react";

import type { ConfigHome, ResetWay } from "../../../src/core/contract/access-contract.ts";
import { OWNER_KEY, RESET } from "../base/access-text.ts";
import { LIBRARY_PATH } from "../base/address.ts";
import { useNavigate } from "../base/navigate-context.ts";
import { AuthShell } from "../kit/AuthShell.tsx";
import { OwnerKeyReveal } from "../kit/OwnerKeyReveal.tsx";
import { ConfiguredResetForm } from "./ConfiguredResetForm.tsx";
import { LogResetForm } from "./LogResetForm.tsx";
import { forgetResetCodes } from "./reset-code-memory.ts";
import { useLogWrite } from "./use-log-reset.ts";
import type { IssuedReset } from "./use-log-reset.ts";

function ResetReveal({
  ownerKey,
  done,
  patient = false,
  expiry,
}: Pick<ComponentProps<typeof OwnerKeyReveal>, "done" | "patient" | "expiry"> &
  Readonly<{ ownerKey: string }>) {
  return (
    <OwnerKeyReveal
      value={ownerKey}
      title={OWNER_KEY.changed}
      heading="h1"
      className="door-title"
      label={RESET.done}
      done={done}
      patient={patient}
      expiry={expiry}
    />
  );
}

function LogReset({ done }: Readonly<{ done: () => void }>) {
  const write = useLogWrite();
  const { restart } = write;
  const [issued, setIssued] = useState<IssuedReset | null>(null);
  const [revokeTokens, setRevokeTokens] = useState(false);
  const [restarted, setRestarted] = useState(false);
  const accept = useCallback((reset: IssuedReset) => {
    setRevokeTokens(reset.revokeTokens);
    setIssued(reset);
  }, []);
  const startAgain = useCallback(() => {
    setIssued(null);
    setRestarted(true);
    restart();
  }, [restart]);

  if (issued === null) {
    return (
      <LogResetForm
        write={write}
        revokeTokens={revokeTokens}
        restarted={restarted}
        issued={accept}
      />
    );
  }

  const { ownerKey, deadline } = issued;

  return (
    <ResetReveal
      ownerKey={ownerKey}
      done={done}
      {...(deadline === null ? {} : { expiry: { deadline, restart: startAgain } })}
    />
  );
}

function ConfiguredReset({ way, done }: Readonly<{ way: ConfigHome; done: () => void }>) {
  const [ownerKey, setOwnerKey] = useState<string | null>(null);

  return ownerKey === null ? (
    <ConfiguredResetForm way={way} issued={setOwnerKey} />
  ) : (
    <ResetReveal ownerKey={ownerKey} done={done} patient={way === "secret"} />
  );
}

export function ResetScreen({ way, signedIn }: Readonly<{ way: ResetWay; signedIn: () => void }>) {
  const navigate = useNavigate();
  const done = useCallback(() => {
    forgetResetCodes();
    navigate(LIBRARY_PATH);
    signedIn();
  }, [navigate, signedIn]);

  return (
    <AuthShell>
      {way === "log" ? (
        <LogReset done={done} />
      ) : (
        <ConfiguredReset key={way} way={way} done={done} />
      )}
    </AuthShell>
  );
}
