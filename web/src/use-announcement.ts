import { useCallback, useState } from "react";

export type Announcement = Readonly<{ text: string; failed: boolean }>;

export function useAnnouncement() {
  const [announcement, setAnnouncement] = useState<Announcement>({ text: "", failed: false });

  const announce = useCallback((text: string): void => {
    setAnnouncement({ text, failed: false });
  }, []);

  return { announcement, announce };
}
