import { useEffect, useMemo, useState } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { once } from "../base/module-unavailable.ts";
import type { drawFormula } from "./draw-formula.ts";

interface Drawing {
  readonly drawFormula: typeof drawFormula;
}

let loaded: Drawing | null = null;

const load = once(async () => {
  loaded = await import("./draw-formula.ts");

  return loaded;
});

export function useFormula(tex: string, block: boolean): Element | null {
  const [drawing, setDrawing] = useState(loaded);

  useEffect(() => {
    if (drawing === null) void load().then(setDrawing, NOTHING);
  }, [drawing]);

  return useMemo(() => drawing?.drawFormula(tex, block) ?? null, [block, drawing, tex]);
}
