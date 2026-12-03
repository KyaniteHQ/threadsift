import { useCallback, useState } from "react";

import type { XReaderChoice } from "../../src/core/contract/x-settings-contract.ts";
import type { SectionSpec } from "./LoadedSection.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { SettingsResult } from "./SettingsForm.tsx";
import { outcomeOf, runningAction, useActionFlow } from "./use-settings-action.ts";
import type { XAction } from "./x-api-form.ts";
import { X_API_TEXT as copy } from "./x-api-text.ts";
import { fetchXSettings, saveXReader, type XSectionView } from "./x-api.ts";
import { X_TEXT } from "./x-text.ts";
import { XLimitForm } from "./XLimitForm.tsx";
import { ReaderChoice } from "./XReaderChoice.tsx";
import { CliNotes, States } from "./XReaderStates.tsx";
import { XTokenForm } from "./XTokenForm.tsx";

const FAILED = {
  reader: X_TEXT.failed,
  save: copy.failed,
  remove: copy.failed,
  verify: copy.failed,
  limits: copy.failed,
};

function XRows({
  view,
  changed,
}: Readonly<{ view: XSectionView; changed: (view: XSectionView) => void }>) {
  const { flow, run } = useActionFlow<XAction>(FAILED);
  const running = runningAction(flow);
  const pick = useCallback(
    (reader: XReaderChoice) => {
      void run("reader", async () => {
        changed({ ...(await saveXReader(reader)), spend: view.spend });
        return null;
      });
    },
    [run, changed, view.spend],
  );
  const controls = { view, changed, run, running };
  return (
    <>
      <ReaderChoice view={view} busy={running !== null} pick={pick} />
      <XLimitForm {...controls} />
      <XTokenForm {...controls} />
      <SettingsResult outcome={outcomeOf(flow)} />
      <States view={view} />
      <CliNotes view={view} />
    </>
  );
}

export const X_SECTION: SectionSpec<XSectionView> = {
  id: "x-posts",
  title: X_TEXT.sectionTitle,
  intro: X_TEXT.intro,
  loadFailed: X_TEXT.loadFailed,
  Form: XRows,
};

export function useXRefresh(initial: Loaded<XSectionView>) {
  const [x, setX] = useState(initial);
  const [version, setVersion] = useState(0);

  const refresh = useCallback(() => {
    void fetchXSettings().then(
      (view) => {
        setX({ kind: "ready", view });
        setVersion((current) => current + 1);

        return null;
      },
      () => null,
    );
  }, []);

  return { x, version, refresh };
}
