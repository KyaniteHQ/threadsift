import {
  type ReactNode,
  type RefObject,
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import { ANNOUNCE_SETTLE_MS, Announcement } from "./Announcement.tsx";
import { useAfter } from "./use-form.ts";

interface Voice {
  readonly said: string;
  readonly next: string | null;
  readonly failed: boolean;
}

interface FieldVoice {
  readonly surface: HTMLElement | null;
  readonly mount: (element: HTMLElement | null) => void;
  readonly announce: (text: string, failed?: boolean) => void;
  readonly retract: (text: string) => void;
}

const SILENT: Voice = { said: "", next: null, failed: false };

export const FieldVoiceContext = createContext<FieldVoice | null>(null);

export function FieldAnnouncer({ children }: Readonly<{ children: ReactNode }>) {
  const [voice, setVoice] = useState(SILENT);
  const [surface, setSurface] = useState<HTMLElement | null>(null);
  const { next } = voice;

  const announce = useCallback((text: string, failed = false) => {
    setVoice({ said: "", next: text, failed });
  }, []);

  const retract = useCallback((text: string) => {
    setVoice((held) => (held.said === text || held.next === text ? SILENT : held));
  }, []);

  const say = useCallback(() => {
    if (voice.next !== null) setVoice({ ...voice, said: voice.next, next: null });
  }, [voice]);

  useAfter(next !== null, ANNOUNCE_SETTLE_MS, say);

  const mount = useCallback((element: HTMLElement | null) => {
    setSurface(element);
    setVoice((held) => (held.next === null ? SILENT : { ...held }));
  }, []);

  const api = useMemo(
    () => ({ announce, retract, mount, surface }),
    [announce, mount, retract, surface],
  );

  const announcement = <Announcement text={voice.said} failed={voice.failed} />;

  return (
    <FieldVoiceContext value={api}>
      {children}
      {surface === null ? announcement : createPortal(announcement, surface)}
    </FieldVoiceContext>
  );
}

export function useRequiredVoice(missing: boolean, spoken: string | null) {
  const voice = use(FieldVoiceContext);

  useEffect(() => {
    return () => {
      if (missing && spoken !== null && voice !== null) voice.retract(spoken);
    };
  }, [missing, spoken, voice]);

  return useCallback(
    (empty: boolean) => {
      if (empty && !missing && spoken !== null && voice !== null) voice.announce(spoken);
    },
    [missing, spoken, voice],
  );
}

export function useFieldAnnouncementsIn(
  dialog: RefObject<HTMLDialogElement | null>,
  modal: boolean,
) {
  const voice = use(FieldVoiceContext);
  const mount = voice?.mount;

  useLayoutEffect(() => {
    if (!modal) return NOTHING;
    mount?.(dialog.current);

    return () => {
      mount?.(null);
    };
  }, [dialog, modal, mount]);
}
