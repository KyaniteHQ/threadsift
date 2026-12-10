import { useCallback, useState } from "react";

import type { SetupCodeProblem } from "../../src/core/contract/setup-code.ts";
import { SETUP } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { AuthShell } from "./AuthShell.tsx";
import { CodeStep } from "./CodeStep.tsx";
import { Command } from "./Command.tsx";
import { useNavigate } from "./navigate-context.ts";
import { OwnerKeyReveal } from "./OwnerKeyReveal.tsx";
import { BACKUP_SETTINGS_PATH, LIBRARY_PATH } from "./routing.ts";
import { StartStep } from "./StartStep.tsx";

type SetupStep =
  | { readonly name: "code" }
  | { readonly name: "key"; readonly value: string }
  | { readonly name: "start" }
  | { readonly name: "unavailable"; readonly reason: SetupCodeProblem };

function UnavailableBlock({ reason }: Readonly<{ reason: SetupCodeProblem }>) {
  return (
    <AssertiveNote as="div" className="stack">
      <h1 className="auth-title">{reason === "missing" ? SETUP.missingTitle : SETUP.shortTitle}</h1>
      <p>{reason === "missing" ? SETUP.missingHelp : SETUP.shortHelp}</p>
      {reason === "missing" ? <Command text={SETUP.missingCommand} /> : null}
    </AssertiveNote>
  );
}

type SetupScreenProps = Readonly<{
  problem: SetupCodeProblem | null;
  refresh: () => void;
  signedIn: () => void;
}>;

export function SetupScreen({ problem, refresh, signedIn }: SetupScreenProps) {
  const navigate = useNavigate();
  const [step, setStep] = useState<SetupStep>(
    problem === null ? { name: "code" } : { name: "unavailable", reason: problem },
  );

  const created = useCallback((value: string) => {
    setStep({ name: "key", value });
  }, []);
  const unavailable = useCallback((reason: SetupCodeProblem) => {
    setStep({ name: "unavailable", reason });
  }, []);
  const showStart = useCallback(() => {
    setStep({ name: "start" });
  }, []);
  const leaveTo = useCallback(
    (address: string) => () => {
      navigate(address);
      signedIn();
    },
    [navigate, signedIn],
  );

  return (
    <AuthShell>
      {step.name === "code" ? (
        <CodeStep created={created} unavailable={unavailable} exists={refresh} />
      ) : null}
      {step.name === "unavailable" ? <UnavailableBlock reason={step.reason} /> : null}
      {step.name === "key" ? (
        <OwnerKeyReveal
          value={step.value}
          heading="h1"
          className="auth-title"
          title={SETUP.keyTitle}
          label={SETUP.continue}
          done={showStart}
        />
      ) : null}
      {step.name === "start" ? (
        <StartStep
          startEmpty={leaveTo(LIBRARY_PATH)}
          startRestore={leaveTo(BACKUP_SETTINGS_PATH)}
        />
      ) : null}
    </AuthShell>
  );
}
