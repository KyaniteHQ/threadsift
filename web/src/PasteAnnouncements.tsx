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
  const modal = (voice?.surface ?? null) !== null;
  const text = saving ? SAVING_STATUS : polite || alert;
  const failed = !saving && alert !== "";

  useEffect(() => {
    if (modal && text !== "") voice?.announce(text, failed);
  }, [failed, modal, text, voice]);

  return (
    <>
      <output className="vh" aria-live="polite" aria-atomic="true">
        {modal || failed ? "" : text}
      </output>
      <div className="vh" role="alert">
        {modal || !failed ? "" : alert}
      </div>
    </>
  );
}
