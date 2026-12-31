import { useCallback, useState } from "react";

import type { SetupCodeProblem } from "../../../src/core/contract/setup-code.ts";
import { SETUP } from "../base/access-text.ts";
import { LIBRARY_PATH, settingPath } from "../base/address.ts";
import { useNavigate } from "../base/navigate-context.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { AuthShell, DoorTitle } from "../kit/AuthShell.tsx";
import { FORM_CLASS } from "../kit/form-class.ts";
import { OwnerKeyReveal } from "../kit/OwnerKeyReveal.tsx";
import { CodeStep } from "./CodeStep.tsx";
import { StartStep } from "./StartStep.tsx";

type SetupStep =
  | { readonly name: "code" }
  | { readonly name: "key"; readonly value: string }
  | { readonly name: "start" }
  | { readonly name: "unavailable"; readonly reason: SetupCodeProblem };

function UnavailableBlock({ reason }: Readonly<{ reason: SetupCodeProblem }>) {
  return (
    <AssertiveNote as="div" className={FORM_CLASS}>
      <DoorTitle>{reason === "missing" ? SETUP.missingTitle : SETUP.shortTitle}</DoorTitle>
      <p>{reason === "missing" ? SETUP.missingHelp : SETUP.shortHelp}</p>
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
          place="door"
          title={SETUP.keyTitle}
          label={SETUP.continue}
          done={showStart}
        />
      ) : null}
      {step.name === "start" ? (
        <StartStep
          startEmpty={leaveTo(LIBRARY_PATH)}
          startRestore={leaveTo(settingPath("backup"))}
        />
      ) : null}
    </AuthShell>
  );
}
