import type { Loaded } from "../base/loaded.ts";
import type { AiView } from "../data/ai-api.ts";
import { AI_TEXT } from "./ai-text.ts";
import { AiForm } from "./AiForm.tsx";
import { LoadedSection } from "./LoadedSection.tsx";
import { aiState } from "./setting-state.ts";

export function AiSection({ initial }: Readonly<{ initial: Loaded<AiView> | undefined }>) {
  return (
    <LoadedSection
      id="ai"
      loadFailed={AI_TEXT.loadFailed}
      initial={initial}
      stateOf={aiState}
      Form={AiForm}
    />
  );
}
