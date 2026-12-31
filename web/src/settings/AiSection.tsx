import type { Loaded } from "../base/loaded.ts";
import { aiException } from "../base/setting-exceptions.ts";
import { fetchAiSettings } from "../data/ai-api.ts";
import type { AiView } from "../data/ai-api.ts";
import { AI_TEXT } from "./ai-text.ts";
import { AiForm } from "./AiForm.tsx";
import { LoadedSection } from "./LoadedSection.tsx";

export function AiSection({ initial }: Readonly<{ initial: Loaded<AiView> | undefined }>) {
  return (
    <LoadedSection
      id="ai"
      help={AI_TEXT.help}
      loadFailed={AI_TEXT.loadFailed}
      initial={initial}
      read={fetchAiSettings}
      exception={aiException}
      Form={AiForm}
    />
  );
}
