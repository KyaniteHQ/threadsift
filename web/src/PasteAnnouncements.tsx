import { useContext } from "react";

import { FieldVoiceContext } from "./field-voice-context.ts";
import { announcementsOf } from "./paste-card.ts";
import type { Face } from "./paste-card.ts";
import { SequencedAnnouncement } from "./SequencedAnnouncement.tsx";
import { SAVING_STATUS } from "./text.ts";

export function PasteAnnouncements({
  face,
  saving,
  press,
}: Readonly<{ face: Face | null; saving: boolean; press: number }>) {
  const { polite, alert } = announcementsOf(face);
  const surface = useContext(FieldVoiceContext)?.surface ?? document.body;
  return (
    <SequencedAnnouncement
      text={saving ? SAVING_STATUS : polite || alert}
      phase={saving ? SAVING_STATUS : (face?.title ?? "")}
      failed={!saving && alert !== ""}
      surface={surface}
      press={press}
    />
  );
}
