import { useCallback, useState } from "react";

export type Loaded<View> =
  | { readonly kind: "failed" }
  | { readonly kind: "ready"; readonly view: View };

export async function settled<View>(
  load: (signal: AbortSignal) => Promise<View>,
  signal: AbortSignal,
): Promise<Loaded<View>> {
  try {
    return { kind: "ready", view: await load(signal) };
  } catch {
    return { kind: "failed" };
  }
}

export function viewOf<View>(loaded: Loaded<View> | undefined): View | null {
  return loaded?.kind === "ready" ? loaded.view : null;
}

export function useSaved<View>() {
  const [saved, setSaved] = useState<Loaded<View>>();

  const ready = useCallback((view: View) => {
    setSaved({ kind: "ready", view });
  }, []);

  return { saved, ready };
}
