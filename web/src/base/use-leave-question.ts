import { useEffect } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";

function ask(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

export function useLeaveQuestion(unsaved: boolean): void {
  useEffect(() => {
    if (!unsaved) return NOTHING;

    window.addEventListener("beforeunload", ask);

    return () => {
      window.removeEventListener("beforeunload", ask);
    };
  }, [unsaved]);
}
