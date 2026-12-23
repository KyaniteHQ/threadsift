import type { Source } from "../../src/core/contract/item-contract.ts";
import { SourceLogo, hasLogo } from "./SourceLogo.tsx";
import { SOURCE_LABELS } from "./text.ts";

export function SourceMark({ source }: Readonly<{ source: Source }>) {
  const name = SOURCE_LABELS[source];

  return hasLogo(source) ? <SourceLogo source={source} label={name} /> : name;
}
