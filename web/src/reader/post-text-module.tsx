import { use } from "react";
import type { ComponentProps, ReactElement } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { unavailable } from "../base/module-unavailable.ts";
import { HighlightAction } from "./HighlightAction.tsx";
import { useSpans } from "./highlights-context.ts";
import type { PostText } from "./PostText.tsx";

interface PostTextExports {
  readonly PostText: typeof PostText;
}

function readAtOnce<Value>(promise: Promise<Value>): Promise<Value> {
  void promise.then((value) => Object.assign(promise, { status: "fulfilled", value }), NOTHING);

  return promise;
}

const loading: Promise<PostTextExports> = readAtOnce(import("./PostText.tsx").catch(unavailable));

const ready = readAtOnce(
  loading.then(
    () => true,
    () => false,
  ),
);

export function useTextReady(needed: boolean): boolean {
  return !needed || use(ready);
}

export function PostTextView({
  targetKey,
  ...props
}: Readonly<
  Omit<ComponentProps<PostTextExports["PostText"]>, "spans"> & { targetKey: string }
>): ReactElement {
  const { PostText } = use(loading);
  const spans = useSpans(targetKey);

  return (
    <>
      <PostText {...props} targetKey={targetKey} spans={spans} />
      <HighlightAction targetKey={targetKey} />
    </>
  );
}
