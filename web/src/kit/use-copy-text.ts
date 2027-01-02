import { useCallback, useState } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { useAfter } from "../base/use-form.ts";

const COPIED_MS = 2000;

const NO_BREAK_SPACE = "\u00A0";

function confirmationOf(presses: number): string {
  return presses % 2 === 0 ? `${SETTINGS.copied}${NO_BREAK_SPACE}` : SETTINGS.copied;
}

export function useCopyText(value: string | (() => string), refused: () => void) {
  const [copied, setCopied] = useState(false);
  const [presses, setPresses] = useState(0);
  const [failed, setFailed] = useState(false);

  const clearCopied = useCallback(() => {
    setCopied(false);
  }, []);

  useAfter(copied && presses, COPIED_MS, clearCopied);

  const copy = useCallback(() => {
    const write = async (): Promise<void> => {
      try {
        await navigator.clipboard.writeText(typeof value === "string" ? value : value());
        setFailed(false);
        setCopied(true);
        setPresses((count) => count + 1);
      } catch {
        setCopied(false);
        setFailed(true);
        refused();
      }
    };

    void write();
  }, [value, refused]);

  const announcement = copied ? confirmationOf(presses) : "";

  return { copied, announcement, failed, copy };
}
