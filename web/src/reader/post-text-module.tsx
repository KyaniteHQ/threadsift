import { use } from "react";
import type { ComponentProps, ReactElement } from "react";

import { unavailable } from "../base/module-unavailable.ts";
import { HighlightAction } from "./HighlightAction.tsx";
import { useSpans } from "./highlights-context.ts";
import type { PostText } from "./PostText.tsx";

interface PostTextExports {
  readonly PostText: typeof PostText;
}

let loaded: PostTextExports | null = null;

const loading: Promise<PostTextExports> = import("./PostText.tsx").then((module) => {
  loaded = module;

  return module;
}, unavailable);

const ready = loading.then(
  () => true,
  () => false,
);

export function useTextReady(needed: boolean): boolean {
  return !needed || loaded !== null || use(ready);
}

export function PostTextView({
  targetKey,
  ...props
}: Readonly<
  Omit<ComponentProps<PostTextExports["PostText"]>, "spans"> & { targetKey: string }
>): ReactElement {
  const { PostText } = loaded ?? use(loading);
  const spans = useSpans(targetKey);

  return (
    <>
      <PostText {...props} targetKey={targetKey} spans={spans} />
      <HighlightAction targetKey={targetKey} />
    </>
  );
}
