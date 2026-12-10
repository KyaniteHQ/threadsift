import { externalAddressCheck, isRefusedHost } from "../contract/addresses.ts";
import { NetworkFailure } from "./network.ts";

interface Resolved {
  readonly address: string;
}

type PublicAddresses<Address extends Resolved> =
  | { readonly kind: "public"; readonly addresses: [Address, ...Array<Address>] }
  | { readonly kind: "refused"; readonly failure: NetworkFailure };

export function assertPublicHost(url: string, own?: () => ReadonlyArray<string>): void {
  if (isRefusedHost(new URL(url).hostname, own)) {
    const reason =
      own === undefined
        ? "the host is not globally reachable"
        : "the host is not an allowed destination";

    throw new NetworkFailure("refused", reason);
  }
}

export function publicAddressesOf<Address extends Resolved>(
  subject: string,
  resolved: ReadonlyArray<Address>,
  own: ReadonlyArray<string>,
): PublicAddresses<Address> {
  const external = externalAddressCheck(own);
  const [first, ...rest] = resolved.filter(({ address }) => external(address));

  return first === undefined
    ? {
        kind: "refused",
        failure: new NetworkFailure("refused", `${subject} has no allowed destination address`),
      }
    : { kind: "public", addresses: [first, ...rest] };
}
