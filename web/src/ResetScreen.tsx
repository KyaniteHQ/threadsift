import { useCallback, useState } from "react";

import type { ResetWay } from "../../src/core/contract/access-contract.ts";
import { OWNER_KEY, RESET } from "./access-text.ts";
import { AuthShell } from "./AuthShell.tsx";
import { ConfiguredResetForm } from "./ConfiguredResetForm.tsx";
import { LogResetForm } from "./LogResetForm.tsx";
import { useNavigate } from "./navigate-context.ts";
import { OwnerKeyReveal } from "./OwnerKeyReveal.tsx";
import { forgetResetCodes } from "./reset-code-memory.ts";
import { LIBRARY_PATH } from "./routing.ts";

function ResetForm({
  way,
  issued,
}: Readonly<{ way: ResetWay; issued: (ownerKey: string) => void }>) {
  return way === "log" ? (
    <LogResetForm issued={issued} />
  ) : (
    <ConfiguredResetForm key={way} way={way} issued={issued} />
  );
}

export function ResetScreen({ way, signedIn }: Readonly<{ way: ResetWay; signedIn: () => void }>) {
  const navigate = useNavigate();
  const [ownerKey, setOwnerKey] = useState<string | null>(null);
  const done = useCallback(() => {
    forgetResetCodes();
    navigate(LIBRARY_PATH);
    signedIn();
  }, [navigate, signedIn]);

  return (
    <AuthShell>
      {ownerKey === null ? (
        <ResetForm way={way} issued={setOwnerKey} />
      ) : (
        <OwnerKeyReveal
          value={ownerKey}
          title={OWNER_KEY.changed}
          heading="h1"
          className="auth-title"
          label={RESET.done}
          done={done}
          patient={way === "secret"}
        />
      )}
    </AuthShell>
  );
}
