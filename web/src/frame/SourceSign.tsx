import type { Source } from "../../../src/core/contract/item-contract.ts";
import { Icon } from "../kit/Icon.tsx";
import { SourceLogo, hasLogo } from "./SourceLogo.tsx";

export function SourceSign({ source }: Readonly<{ source: Source }>) {
  return hasLogo(source) ? (
    <SourceLogo source={source} />
  ) : (
    <Icon name={source === "article" ? "article" : "link"} className="ic" />
  );
}
