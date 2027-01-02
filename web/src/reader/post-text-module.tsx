import { useSyncExternalStore } from "react";
import type { ComponentProps, ReactElement } from "react";

import { createListeners } from "../base/listeners.ts";
import { HighlightAction } from "./HighlightAction.tsx";
import { useSpans } from "./highlights-context.ts";
import type { PostText } from "./PostText.tsx";

interface PostTextExports {
  readonly PostText: typeof PostText;
}

type TextCode = "loading" | "failed" | PostTextExports;

const { subscribe, tell } = createListeners();

let code: TextCode = "loading";

const codeNow = (): TextCode => code;

async function load(): Promise<void> {
  try {
    code = await import("./PostText.tsx");
  } catch {
    code = "failed";
  }

  tell();
}

void load();

export function useTextCode(): TextCode {
  return useSyncExternalStore(subscribe, codeNow, codeNow);
}

export function PostTextView({
  targetKey,
  ...props
}: Readonly<
  Omit<ComponentProps<PostTextExports["PostText"]>, "spans"> & { targetKey: string }
>): ReactElement | null {
  const textCode = useTextCode();
  const spans = useSpans(targetKey);

  if (typeof textCode === "string") return null;

  return (
    <>
      <textCode.PostText {...props} targetKey={targetKey} spans={spans} />
      <HighlightAction targetKey={targetKey} />
    </>
  );
}
