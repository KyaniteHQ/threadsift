import type { RunAction } from "./use-settings-action.ts";
import type { XSectionView } from "./x-api.ts";

export type XAction = "reader" | "save" | "remove" | "verify" | "limits";

export interface XControls {
  readonly view: XSectionView;
  readonly changed: (view: XSectionView) => void;
  readonly run: RunAction<XAction>;
  readonly running: XAction | null;
}
