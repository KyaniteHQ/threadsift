import { useCallback, useState } from "react";

import { LOGIN } from "./access-text.ts";
import { LoginScreen } from "./LoginScreen.tsx";
import { useNavigate } from "./navigate-context.ts";
import { ResetScreen } from "./ResetScreen.tsx";
import { LIBRARY_PATH } from "./routing.ts";

export function SignedOutScreen({
  name,
  signedIn,
  notice,
}: Readonly<{ name: "login" | "reset"; signedIn: () => void; notice: string | undefined }>) {
  const navigate = useNavigate();
  const [justReset, setJustReset] = useState(false);

  const forgetReset = useCallback(() => {
    setJustReset(false);
  }, []);

  const resetDone = useCallback(() => {
    setJustReset(true);
    navigate(LIBRARY_PATH);
  }, [navigate]);

  return name === "reset" ? (
    <ResetScreen done={resetDone} />
  ) : (
    <LoginScreen
      signedIn={signedIn}
      notice={justReset ? LOGIN.resetDone : notice}
      forgetReset={forgetReset}
    />
  );
}
