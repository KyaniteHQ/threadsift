export const licenceLine = /^SPDX-License-Identifier:\s+\S/mu;

export const constraintWithUpstreamLink = /^\S.*\shttps:\/\/\S+$/u;

export const onlyShebangBefore = /^(?:#![^\n]*\n)?\s*$/u;
