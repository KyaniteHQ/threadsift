export const licenceLine = /^SPDX-License-Identifier:\s+\S/mu;

export const constraintWithUpstreamLink = /^\S.*\shttps:\/\/\S+$/u;

export const onlyShebangBefore = /^(?:#![^\n]*\n)?\s*$/u;

export function blockBody(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*\*?\s*/u, "").trim())
    .filter((line) => line !== "")
    .join("\n");
}
