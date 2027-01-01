import { LOOPBACK_HOSTNAMES } from "../../../src/core/contract/addresses.ts";
import { LOGIN } from "./access-text.ts";

export function lostSignInText({
  protocol,
  hostname,
}: Readonly<Pick<Location, "protocol" | "hostname">>): string {
  if (protocol === "https:") return LOGIN.lostOverHttps;

  return LOOPBACK_HOSTNAMES.has(hostname) ? LOGIN.lostOnLoopback : LOGIN.lostOverHttp;
}
