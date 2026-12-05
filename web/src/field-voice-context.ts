import { createContext } from "react";

interface FieldVoice {
  readonly surface: HTMLElement | null;
  readonly mount: (element: HTMLElement | null) => void;
  readonly announce: (text: string, failed?: boolean) => void;
  readonly retract: (text: string) => void;
}

export const FieldVoiceContext = createContext<FieldVoice | null>(null);
