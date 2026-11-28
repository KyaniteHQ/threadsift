import type { ReactNode } from "react";

import type { SettingsLoad } from "./settings-load-types.ts";

export interface SectionLink {
  readonly id: string;
  readonly title: string;
}

export interface SettingsPart {
  readonly links: readonly SectionLink[];
  readonly draw: (loaded: SettingsLoad) => ReactNode;
}
