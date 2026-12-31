import { useCallback, useRef, useState } from "react";

import { useFocusOnMount } from "../base/use-form.ts";

export function useInlineForm() {
  const [state, setState] = useState<"unused" | "open" | "closed">("unused");
  const opener = useRef<HTMLButtonElement>(null);
  useFocusOnMount(opener, state === "closed");

  const show = useCallback(() => {
    setState("open");
  }, []);
  const close = useCallback(() => {
    setState("closed");
  }, []);

  return { shown: state === "open", opener, show, close };
}
