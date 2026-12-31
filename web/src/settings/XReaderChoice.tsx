import { useCallback } from "react";

import {
  X_READER_CHOICES,
  XReaderInputSchema,
} from "../../../src/core/contract/x-settings-contract.ts";
import type { XReaderChoice } from "../../../src/core/contract/x-settings-contract.ts";
import { filled } from "../base/filled.ts";
import { X_API_TEXT as copy, xAmount } from "../base/x-api-text.ts";
import { BOT_STATES, READER_HELP, READER_LABELS, X_TEXT } from "../base/x-text.ts";
import { joined } from "../kit/FormField.tsx";
import { SelectField } from "../kit/SelectField.tsx";
import { SettingsResult } from "../kit/SettingsForm.tsx";
import type { Outcome } from "../kit/use-settings-action.ts";
import type { XSectionView } from "./x-api.ts";

function autoReason(view: Readonly<XSectionView>) {
  const item = xAmount(view.spend.itemLimitMicros);
  return {
    "bot-ready": copy.autoBot,
    "api-token-saved": filled(copy.autoApi, { item }),
    "no-reader": copy.autoNone,
  }[view.auto.because];
}

function hintOf(view: Readonly<XSectionView>) {
  const { reader, bot } = view;

  if (reader === "auto") return autoReason(view);

  const problem =
    reader === "grok-bot" && bot !== "ready"
      ? filled(X_TEXT.botState, { state: BOT_STATES[bot] })
      : null;

  return joined(problem, READER_HELP[reader]);
}

export function ReaderChoice({
  view,
  busy,
  outcome,
  pick,
}: Readonly<{
  view: XSectionView;
  busy: boolean;
  outcome: Outcome | null;
  pick: (reader: XReaderChoice) => void;
}>) {
  const change = useCallback(
    (reader: string) => {
      pick(XReaderInputSchema.parse({ reader }).reader);
    },
    [pick],
  );

  return (
    <div className="grid gap-1">
      <SelectField
        name="reader"
        label={X_TEXT.readerLabel}
        value={view.reader}
        help={X_TEXT.help}
        hint={hintOf(view)}
        busy={busy}
        change={change}
      >
        {X_READER_CHOICES.map((reader) => (
          <option key={reader} value={reader}>
            {READER_LABELS[reader]}
          </option>
        ))}
      </SelectField>
      <SettingsResult outcome={outcome} />
    </div>
  );
}
