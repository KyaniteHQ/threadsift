import { useCallback, useId, useMemo } from "react";
import type { ChangeEvent, KeyboardEvent } from "react";

import type { ModelOption } from "../../../src/core/contract/ai-settings-contract.ts";
import { clearOnEscape } from "../base/clear-on-escape.ts";
import { filled } from "../base/filled.ts";
import { SETTING_BOX, SETTING_NOTE } from "../kit/SettingParts.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { AI_TEXT, modelMatchCount } from "./ai-text.ts";

export const MODEL_FILTER_OVER = 20;

export const MODEL_ROWS_SHOWN = 100;

const WORD_GAP = /\s+/u;

function wordsOf(query: string): ReadonlyArray<string> {
  return query
    .toLowerCase()
    .split(WORD_GAP)
    .filter((word) => word !== "");
}

export function useModelMatches(
  options: ReadonlyArray<ModelOption>,
  query: string,
): ReadonlyArray<ModelOption> {
  const searchable = useMemo(
    () =>
      options.map((option) => ({
        option,
        text: `${option.label ?? ""} ${option.id}`.toLowerCase(),
      })),
    [options],
  );

  return useMemo(() => {
    const words = wordsOf(query);

    if (words.length === 0) return options;

    return searchable
      .filter(({ text }) => words.every((word) => text.includes(word)))
      .map(({ option }) => option);
  }, [options, searchable, query]);
}

function takeKey(event: KeyboardEvent<HTMLInputElement>, change: (query: string) => void): void {
  if (event.key === "Enter") event.preventDefault();

  clearOnEscape(event, () => {
    change("");
  });
}

function countText(matches: number, shown: number): string {
  if (matches === 0) return AI_TEXT.modelsNoMatch;

  if (matches > shown) {
    return filled(AI_TEXT.modelsCapped, { shown: String(shown), count: String(matches) });
  }

  return modelMatchCount(matches);
}

export function ModelFilter({
  query,
  matches,
  shown,
  change,
}: Readonly<{
  query: string;
  matches: number;
  shown: number;
  change: (query: string) => void;
}>) {
  const id = useId();
  const count = countText(matches, shown);

  const edit = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      change(event.target.value);
    },
    [change],
  );

  const press = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      takeKey(event, change);
    },
    [change],
  );

  return (
    <div className="fld">
      <div className={`field ${SETTING_BOX}`}>
        <input
          id={id}
          type="search"
          aria-label={AI_TEXT.modelFilter}
          placeholder={AI_TEXT.modelFilter}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          value={query}
          onChange={edit}
          onKeyDown={press}
        />
      </div>
      {matches === 0 || matches > shown ? <p className={SETTING_NOTE}>{count}</p> : null}
      <SettledAnnouncement text={count} />
    </div>
  );
}
