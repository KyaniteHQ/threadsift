import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";

import { SETTINGS } from "../base/access-text.ts";
import { APP_LANGUAGE, UNKNOWN_LANGUAGE } from "../base/language.ts";
import { Alert } from "../kit/Alert.tsx";
import { selectContents } from "../kit/select-contents.ts";
import { SwapText } from "../kit/SwapText.tsx";
import { useCopyText } from "../kit/use-copy-text.ts";
import type { CodeLanguage } from "./code-languages.ts";
import { CodeText } from "./CodeText.tsx";
import type { CodePart } from "./CodeText.tsx";
import { exceedsFold } from "./fold.ts";
import { highlightIds } from "./highlight-ids.ts";
import { useOpenOnReveal } from "./highlights-context.ts";
import { CODE_COPY_FAILED, FOLD_HIDE, WRAP_LINES, codeName, foldShowLabel } from "./reader-text.ts";
import { refreshFades } from "./scroll-fades.ts";
import { useCodeTokens } from "./use-code-tokens.ts";

function useFoldable(box: RefObject<HTMLElement | null>): boolean {
  const [foldable, setFoldable] = useState(false);

  useLayoutEffect(() => {
    const element = box.current;

    if (element === null) return;

    const measure = (): void => {
      setFoldable(exceedsFold(element));
    };

    measure();
    void document.fonts.ready.then(measure);
  }, [box]);

  return foldable;
}

function useWrapping(box: RefObject<HTMLElement | null>) {
  const [wrapped, setWrapped] = useState(false);

  const toggle = useCallback(() => {
    flushSync(() => {
      setWrapped((now) => !now);
    });

    if (box.current !== null) refreshFades(box.current);
  }, [box]);

  return [wrapped, toggle] as const;
}

function idsOf(parts: ReadonlyArray<CodePart>): ReadonlyArray<number> {
  return parts.flatMap(({ highlights }) => (highlights === null ? [] : highlightIds(highlights)));
}

function CodeBar({
  name,
  text,
  code,
  wrapped,
  toggleWrap,
}: Readonly<{
  name: string | null;
  text: string;
  code: RefObject<HTMLElement | null>;
  wrapped: boolean;
  toggleWrap: () => void;
}>) {
  const nameId = useId();

  const select = useCallback(() => {
    selectContents(code.current);
  }, [code]);

  const { copied, announcement, failed, copy } = useCopyText(text, select);
  const describedBy = name === null ? undefined : nameId;

  return (
    <div className="code-head" lang={APP_LANGUAGE} data-projection-ignore="">
      <Alert text={failed ? CODE_COPY_FAILED : null} />
      <div className="code-bar">
        <span id={nameId} className="code-lang">
          {name}
        </span>
        <button
          type="button"
          className="code-act code-wrap"
          aria-pressed={wrapped}
          aria-describedby={describedBy}
          onClick={toggleWrap}
        >
          {WRAP_LINES}
        </button>
        <button
          type="button"
          className="code-act swap"
          aria-describedby={describedBy}
          onClick={copy}
        >
          <SwapText first={SETTINGS.copy} second={SETTINGS.copied} swapped={copied} />
        </button>
      </div>
      <output className="vh">{announcement}</output>
    </div>
  );
}

export function CodeBlock({
  parts,
  language,
}: Readonly<{ parts: ReadonlyArray<CodePart>; language: CodeLanguage | null }>) {
  const box = useRef<HTMLDivElement>(null);
  const code = useRef<HTMLElement>(null);
  const [open, setOpen] = useOpenOnReveal(({ id }) => idsOf(parts).includes(id));
  const foldable = useFoldable(box);
  const [wrapped, toggleWrap] = useWrapping(box);

  const text = parts.map((part) => part.text).join("");
  const lines = text.split("\n").length;
  const tokens = useCodeTokens(text, language?.key ?? null);

  function toggle(): void {
    setOpen((now) => !now);
  }

  return (
    <div
      ref={box}
      className={foldable && !open ? "code folded" : "code"}
      data-wrapped={wrapped || undefined}
    >
      <CodeBar
        name={language?.name ?? null}
        text={text}
        code={code}
        wrapped={wrapped}
        toggleWrap={toggleWrap}
      />
      <div className="sxw">
        <pre className="sx" lang={APP_LANGUAGE} data-label={codeName(lines)}>
          <code ref={code} lang={UNKNOWN_LANGUAGE}>
            <CodeText parts={parts} tokens={tokens} />
          </code>
        </pre>
      </div>
      {foldable ? (
        <button
          type="button"
          lang={APP_LANGUAGE}
          className="code-more"
          aria-expanded={open}
          onClick={toggle}
        >
          {open ? FOLD_HIDE : foldShowLabel(lines)}
        </button>
      ) : null}
    </div>
  );
}
