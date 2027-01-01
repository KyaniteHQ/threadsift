import { useCallback, useRef } from "react";
import type { CSSProperties } from "react";

import { DIAGRAM_PATH } from "../../../src/core/contract/diagram-address.ts";
import { APP_LANGUAGE } from "../base/language.ts";
import type { CodeLanguage } from "./code-languages.ts";
import { CodeBlock, idsOf } from "./CodeBlock.tsx";
import type { CodePart } from "./CodeText.tsx";
import type { DrawAnswer } from "./diagram-messages.ts";
import { useOpenOnReveal } from "./highlights-context.ts";
import { DIAGRAM, diagramMarksLabel } from "./reader-text.ts";
import { useDiagram } from "./use-diagram.ts";

const SMALLEST_SCALE = 0.875;

const DIAGRAM_LANGUAGE = "mermaid";

type Size = Extract<DrawAnswer, { kind: "drawn" }>;

function sized({ width, height }: Size): CSSProperties {
  return {
    aspectRatio: width / height,
    minWidth: width * SMALLEST_SCALE,
    maxWidth: width,
  };
}

export function isDiagram(language: CodeLanguage | null): boolean {
  return language?.key === DIAGRAM_LANGUAGE;
}

export function DiagramBlock({
  parts,
  language,
}: Readonly<{ parts: ReadonlyArray<CodePart>; language: CodeLanguage | null }>) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const ids = idsOf(parts);
  const [codeShown, setCodeShown] = useOpenOnReveal(({ id }) => ids.includes(id));
  const text = parts.map((part) => part.text).join("");
  const { answer, asked, loaded } = useDiagram(text, box, frame);
  const size = answer?.kind === "drawn" ? answer : null;
  const shown = size !== null && !codeShown;
  const marks = new Set(ids).size;

  const swap = useCallback(() => {
    setCodeShown((now) => !now);
  }, [setCodeShown]);

  return (
    <CodeBlock
      parts={parts}
      language={language}
      drawn={shown}
      waiting={asked && answer === null && !codeShown}
      switchLabel={size === null ? null : DIAGRAM[shown ? "showCode" : "showDiagram"]}
      onSwitch={swap}
    >
      <div
        ref={box}
        className="drawing"
        lang={APP_LANGUAGE}
        data-projection-ignore=""
        data-shown={shown || undefined}
      >
        {asked ? (
          <div className="sxw">
            <div className="sx" data-label={DIAGRAM.name}>
              <iframe
                ref={frame}
                style={size === null ? undefined : sized(size)}
                title={DIAGRAM.name}
                src={DIAGRAM_PATH}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                tabIndex={-1}
                onLoad={loaded}
              />
            </div>
          </div>
        ) : null}
        {shown && marks > 0 ? <p className="drawing-marks">{diagramMarksLabel(marks)}</p> : null}
      </div>
    </CodeBlock>
  );
}
