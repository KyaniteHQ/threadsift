import { useProviderNotice } from "./use-provider-notice.ts";
import { useRedditNote } from "./use-reddit-note.ts";

export function useImportNotices() {
  return { provider: useProviderNotice(), reddit: useRedditNote() };
}
