import { AssertiveNote } from "./Alert.tsx";
import type { Announcement as AnnouncementState } from "./use-announcement.ts";

export function Announcement({
  text,
  failed,
  messageId,
}: Readonly<AnnouncementState & { messageId?: number | undefined }>) {
  const message = text === "" ? null : <span key={messageId}>{text}</span>;
  return (
    <>
      <output className="sr-only" aria-live="polite">
        {failed ? null : message}
      </output>
      <AssertiveNote as="div" className="sr-only">
        {failed ? message : null}
      </AssertiveNote>
    </>
  );
}
