import { createPortal } from "react-dom";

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
  return createPortal(
    <SequencedAnnouncement
      text={saving ? SAVING_STATUS : polite || alert}
      phase={saving ? SAVING_STATUS : (face?.title ?? "")}
      failed={!saving && alert !== ""}
      press={press}
    />,
    document.body,
  );
}
