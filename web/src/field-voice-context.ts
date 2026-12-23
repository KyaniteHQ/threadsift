import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

interface FieldVoice {
  readonly surface: HTMLElement | null;
  readonly mount: (element: HTMLElement | null) => void;
  readonly announce: (text: string, failed?: boolean) => void;
  readonly retract: (text: string) => void;
}

export const FieldVoiceContext = createContext<FieldVoice | null>(null);

export function useVoiceWhile(shown: boolean): FieldVoice | null {
  const voice = useContext(FieldVoiceContext);
  const speak = voice?.announce;
  const retract = voice?.retract;
  const audible = useRef(shown);
  const last = useRef<string | null>(null);

  useLayoutEffect(() => {
    audible.current = shown;

    if (shown || last.current === null) return;

    retract?.(last.current);
    last.current = null;
  }, [retract, shown]);

  const announce = useCallback(
    (text: string, failed?: boolean) => {
      if (!audible.current) return;

      last.current = text;
      speak?.(text, failed);
    },
    [speak],
  );

  return useMemo(() => (voice === null ? null : { ...voice, announce }), [announce, voice]);
}

export function useAnnounceWhile(active: boolean, text: string) {
  const announce = useContext(FieldVoiceContext)?.announce;

  useEffect(() => {
    if (active) announce?.(text);
  }, [active, announce, text]);
}
