import type { Source } from "../../../src/core/contract/item-contract.ts";
import { SOURCE_LABELS } from "../base/text.ts";
import { Icon } from "../kit/Icon.tsx";
import { SourceLogo, hasLogo } from "./SourceLogo.tsx";

export function SourceMark({ source }: Readonly<{ source: Source }>) {
  return hasLogo(source) ? (
    <SourceLogo source={source} label={SOURCE_LABELS[source]} />
  ) : (
    <Icon name={source === "article" ? "article" : "link"} className="size-4" />
  );
}
