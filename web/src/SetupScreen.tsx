import { useCallback, useMemo, useState } from "react";

import type { SetupCodeProblem } from "../../src/core/contract/setup-code.ts";
import { SETUP } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { AuthShell } from "./AuthShell.tsx";
import { CodeStep } from "./CodeStep.tsx";
import { Command } from "./Command.tsx";
import { useNavigate } from "./navigate-context.ts";
import { PasswordStep } from "./PasswordStep.tsx";
import { BACKUP_SETTINGS_PATH, LIBRARY_PATH } from "./routing.ts";
import type { SetupStep } from "./setup-step.ts";
import { StartStep } from "./StartStep.tsx";

function UnavailableBlock({ reason }: Readonly<{ reason: SetupCodeProblem }>) {
  return (
    <AssertiveNote as="div" className="stack">
      <h1 className="auth-title">{reason === "missing" ? SETUP.missingTitle : SETUP.shortTitle}</h1>
      <p>{reason === "missing" ? SETUP.missingHelp : SETUP.shortHelp}</p>
      {reason === "missing" ? <Command text={SETUP.missingCommand} /> : null}
    </AssertiveNote>
  );
}

interface Exits {
  readonly refresh: () => void;
  readonly created: () => void;
  readonly startEmpty: () => void;
  readonly startRestore: () => void;
}

function StepView({
  step,
  go,
  exits,
}: Readonly<{ step: SetupStep; go: (step: SetupStep) => void; exits: Exits }>) {
  switch (step.name) {
    case "code":
    case "code-wrong":
      return <CodeStep wrong={step.name === "code-wrong"} go={go} exists={exits.refresh} />;
    case "password":
      return <PasswordStep code={step.code} go={go} exists={exits.refresh} done={exits.created} />;
    case "start":
      return <StartStep startEmpty={exits.startEmpty} startRestore={exits.startRestore} />;
    case "unavailable":
      return <UnavailableBlock reason={step.reason} />;
    default:
      return step satisfies never;
  }
}

export function SetupScreen({
  problem,
  refresh,
  signedIn,
}: Readonly<{
  problem: SetupCodeProblem | null;
  refresh: () => void;
  signedIn: () => void;
}>) {
  const navigate = useNavigate();
  const [step, setStep] = useState<SetupStep>(
    problem === null ? { name: "code" } : { name: "unavailable", reason: problem },
  );

  const created = useCallback(() => {
    setStep({ name: "start" });
  }, []);

  const leaveTo = useCallback(
    (address: string) => () => {
      navigate(address);
      signedIn();
    },
    [navigate, signedIn],
  );

  const exits = useMemo<Exits>(
    () => ({
      refresh,
      created,
      startEmpty: leaveTo(LIBRARY_PATH),
      startRestore: leaveTo(BACKUP_SETTINGS_PATH),
    }),
    [refresh, created, leaveTo],
  );

  return (
    <AuthShell>
      <StepView step={step} go={setStep} exits={exits} />
    </AuthShell>
  );
}
