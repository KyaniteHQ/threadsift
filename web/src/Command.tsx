import { useCallback, useId, useRef } from "react";

import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { useCopyText } from "./use-copy-text.ts";

const TOKEN = /\s+|<[a-z][a-z-]*>|[^\s<]+|</gu;

const SPACE = /^\s/u;

const PLACEHOLDER = /^<[a-z][a-z-]*>$/u;

function selectContents(element: HTMLElement | null): void {
  if (element === null) return;

  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function Command({ text }: Readonly<{ text: string }>) {
  const id = useId();
  const code = useRef<HTMLElement>(null);

  const select = useCallback(() => {
    selectContents(code.current);
  }, []);

  const { copied, announcement, failed, copy } = useCopyText(text, select);

  return (
    <div className="cmd-box">
      <pre className="cmd">
        <code ref={code} id={`${id}-text`}>
          {[...text.matchAll(TOKEN)].map(({ 0: token, index }) =>
            SPACE.test(token) ? (
              token
            ) : (
              <span
                key={index}
                className={PLACEHOLDER.test(token) ? "cmd-word cmd-ph" : "cmd-word"}
              >
                {token}
              </span>
            ),
          )}
        </code>
      </pre>
      <button type="button" className="btn cmd-copy" aria-describedby={`${id}-text`} onClick={copy}>
        {copied ? SETTINGS.copied : SETTINGS.copy}
      </button>
      <output className="vh">{announcement}</output>
      <Alert text={failed ? SETTINGS.commandCopyFailed : null} />
    </div>
  );
}
