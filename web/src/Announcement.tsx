import { AssertiveNote } from "./Alert.tsx";
import type { Announcement as AnnouncementState } from "./use-announcement.ts";

export const ANNOUNCE_SETTLE_MS = 500;

export function Announcement({
  text,
  failed,
  messageId,
}: Readonly<AnnouncementState & { messageId?: number | undefined }>) {
  const message = text === "" ? null : <span key={messageId}>{text}</span>;
  return (
    <>
      <output className="vh" aria-live="polite">
        {failed ? null : message}
      </output>
      <AssertiveNote as="div" className="vh">
        {failed ? message : null}
      </AssertiveNote>
    </>
  );
}
