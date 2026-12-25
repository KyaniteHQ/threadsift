import { aiException } from "../base/setting-exceptions.ts";
import type { AiView } from "../data/ai-api.ts";
import { AI_TEXT } from "../data/ai-text.ts";
import { AiForm } from "./AiForm.tsx";
import { LoadedSection } from "./LoadedSection.tsx";
import type { Loaded } from "./settings-load-types.ts";

export function AiSection({ initial }: Readonly<{ initial: Loaded<AiView> | undefined }>) {
  return (
    <LoadedSection
      id="ai"
      help={AI_TEXT.help}
      loadFailed={AI_TEXT.loadFailed}
      initial={initial}
      exception={aiException}
      Form={AiForm}
    />
  );
}
