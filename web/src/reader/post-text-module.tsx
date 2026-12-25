import { lazy } from "react";
import type { ComponentProps, ReactElement } from "react";

import { unavailable } from "../base/module-unavailable.ts";
import { HighlightAction } from "./HighlightAction.tsx";
import { useSpans } from "./highlights-context.ts";
import type { PostText } from "./PostText.tsx";

interface PostTextExports {
  readonly PostText: typeof PostText;
}

let loading: Promise<PostTextExports> | null = null;

let ready: Promise<boolean> | null = null;

function postTextModule(): Promise<PostTextExports> {
  loading ??= import("./PostText.tsx").catch(unavailable);

  return loading;
}

export function postTextReady(): Promise<boolean> {
  ready ??= postTextModule().then(
    () => true,
    () => false,
  );

  return ready;
}

const LazyPostText = lazy(() => postTextModule().then(({ PostText }) => ({ default: PostText })));

export function PostTextView({
  targetKey,
  ...props
}: Readonly<
  Omit<ComponentProps<PostTextExports["PostText"]>, "spans"> & { targetKey: string }
>): ReactElement {
  const spans = useSpans(targetKey);

  return (
    <>
      <LazyPostText {...props} targetKey={targetKey} spans={spans} />
      <HighlightAction targetKey={targetKey} />
    </>
  );
}
