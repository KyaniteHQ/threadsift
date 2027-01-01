import { useEffect, useMemo, useState } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { once } from "../base/module-unavailable.ts";
import type { CodeToken, codeTokensOf } from "./code-colors.ts";

interface Colors {
  readonly codeTokensOf: typeof codeTokensOf;
}

let loaded: Colors | null = null;

const load = once(async () => {
  loaded = await import("./code-colors.ts");

  return loaded;
});

export function useCodeTokens(
  code: string,
  language: string | null,
): ReadonlyArray<CodeToken> | null {
  const [colors, setColors] = useState(loaded);

  useEffect(() => {
    if (language !== null && colors === null) void load().then(setColors, NOTHING);
  }, [colors, language]);

  return useMemo(
    () => (colors === null || language === null ? null : colors.codeTokensOf(code, language)),
    [code, colors, language],
  );
}
