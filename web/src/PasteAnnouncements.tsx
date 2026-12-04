import { useContext } from "react";

import { FieldVoiceContext } from "./FieldAnnouncer.tsx";
import { type Face, announcementsOf } from "./paste-card.ts";
import { SequencedAnnouncement } from "./SequencedAnnouncement.tsx";
import { SAVING_STATUS } from "./text.ts";

export function PasteAnnouncements({
  face,
  saving,
}: Readonly<{ face: Face | null; saving: boolean }>) {
  const { polite, alert } = announcementsOf(face);
  const surface = useContext(FieldVoiceContext)?.surface ?? null;
  return (
    <SequencedAnnouncement
      text={saving ? SAVING_STATUS : polite || alert}
      phase={saving ? SAVING_STATUS : (face?.title ?? "")}
      failed={!saving && alert !== ""}
      surface={surface}
    />
  );
}
