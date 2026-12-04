import { useContext, useEffect } from "react";

import { FieldVoiceContext } from "./FieldAnnouncer.tsx";
import { type Face, announcementsOf } from "./paste-card.ts";
import { SAVING_STATUS } from "./text.ts";

export function PasteAnnouncements({
  face,
  saving,
}: Readonly<{ face: Face | null; saving: boolean }>) {
  const { polite, alert } = announcementsOf(face);
  const voice = useContext(FieldVoiceContext);
  const announce = voice?.announce;
  const retract = voice?.retract;
  const text = saving ? SAVING_STATUS : polite || alert;
  const failed = !saving && alert !== "";

  useEffect(() => {
    if (text !== "") announce?.(text, failed);

    return () => retract?.(text);
  }, [announce, failed, retract, text]);

  return null;
}
