import { createContext, useContext, useEffect } from "react";

interface FieldVoice {
  readonly surface: HTMLElement | null;
  readonly mount: (element: HTMLElement | null) => void;
  readonly announce: (text: string, failed?: boolean) => void;
  readonly retract: (text: string) => void;
}

export const FieldVoiceContext = createContext<FieldVoice | null>(null);

export function useAnnounceWhile(active: boolean, text: string) {
  const announce = useContext(FieldVoiceContext)?.announce;

  useEffect(() => {
    if (active) announce?.(text);
  }, [active, announce, text]);
}
