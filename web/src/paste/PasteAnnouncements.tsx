import { createPortal } from "react-dom";

import { SAVING_STATUS } from "../base/text.ts";
import { SequencedAnnouncement } from "../kit/SequencedAnnouncement.tsx";
import { announcementsOf } from "./paste-card.ts";
import type { Face } from "./paste-card.ts";

export function PasteAnnouncements({
  face,
  saving,
  press,
}: Readonly<{ face: Face | null; saving: boolean; press: number }>) {
  const { polite, alert } = announcementsOf(face);
  const opening = saving && face === null;

  return createPortal(
    <SequencedAnnouncement
      text={opening ? SAVING_STATUS : polite || alert}
      phase={opening ? SAVING_STATUS : (face?.title ?? "")}
      failed={alert !== ""}
      press={press}
    />,
    document.body,
  );
}
