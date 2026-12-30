interface Block {
  readonly bits: number;
  readonly network: bigint;
  readonly length: number;
}

const IPV4_BITS = 32;
const IPV6_BITS = 128;
const GROUP_BITS = 16n;
const GROUPS = 8;
const OCTET = /^\d{1,3}$/u;
const HEX_GROUP = /^[\da-f]{1,4}$/iu;
const DOTTED_TAIL = /(?<!\d)(?<quad>\d+\.\d+\.\d+\.\d+)$/u;
const IPV4_LITERAL = /^\d+\.\d+\.\d+\.\d+$/u;

function parseIpv4(text: string): bigint | null {
  const parts = text.split(".");

  if (parts.length !== 4 || !parts.every((part) => OCTET.test(part) && Number(part) <= 255)) {
    return null;
  }

  return parts.reduce((address, part) => (address << 8n) | BigInt(part), 0n);
}

function withHexTail(text: string): string | null {
  const quad = DOTTED_TAIL.exec(text);

  if (quad?.groups?.["quad"] === undefined) {
    return text;
  }

  const address = parseIpv4(quad.groups["quad"]);

  if (address === null) {
    return null;
  }

  return `${text.slice(0, quad.index)}${(address >> GROUP_BITS).toString(16)}:${(address & 0xff_ffn).toString(16)}`;
}

function parseGroups(text: string): Array<bigint> | null {
  if (text === "") {
    return [];
  }

  const pieces = text.split(":");

  return pieces.every((piece) => HEX_GROUP.test(piece))
    ? pieces.map((piece) => BigInt(`0x${piece}`))
    : null;
}

function parseIpv6(text: string): bigint | null {
  const hexText = withHexTail(text);
  const [head = "", tail, extra] = (hexText ?? "").split("::");
  const headGroups = parseGroups(head);
  const tailGroups = tail === undefined ? [] : parseGroups(tail);

  if (hexText === null || extra !== undefined || headGroups === null || tailGroups === null) {
    return null;
  }

  const missing = GROUPS - headGroups.length - tailGroups.length;

  if (tail === undefined ? missing !== 0 : missing < 1) {
    return null;
  }

  const groups = [...headGroups, ...Array.from({ length: missing }, () => 0n), ...tailGroups];

  return groups.reduce((address, group) => (address << GROUP_BITS) | group, 0n);
}

function blockOf(cidr: string): Block {
  const [text = "", length = ""] = cidr.split("/");
  const isIpv6 = text.includes(":");
  const network = isIpv6 ? parseIpv6(text) : parseIpv4(text);

  if (network === null) {
    throw new Error(`${cidr} is not an address block`);
  }

  return { bits: isIpv6 ? IPV6_BITS : IPV4_BITS, network, length: Number(length) };
}

function contains(block: Readonly<Block>, address: bigint): boolean {
  const shift = BigInt(block.bits - block.length);

  return address >> shift === block.network >> shift;
}

const NOT_GLOBALLY_REACHABLE_IPV4 = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.2/32",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
].map((cidr) => blockOf(cidr));

const GLOBAL_UNICAST_IPV6 = blockOf("2000::/3");

const NOT_GLOBALLY_REACHABLE_IPV6 = ["2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"].map(
  (cidr) => blockOf(cidr),
);

const NAT64 = blockOf("64:ff9b::/96");

function isGlobalIpv4(address: bigint): boolean {
  return !NOT_GLOBALLY_REACHABLE_IPV4.some((block) => contains(block, address));
}

function isGlobalIpv6(address: bigint): boolean {
  if (contains(NAT64, address)) {
    return isGlobalIpv4(address & 0xff_ff_ff_ffn);
  }

  return (
    contains(GLOBAL_UNICAST_IPV6, address) &&
    !NOT_GLOBALLY_REACHABLE_IPV6.some((block) => contains(block, address))
  );
}

function isGlobalAddress(address: string): boolean {
  if (address.includes(":")) {
    const parsed = parseIpv6(address);

    return parsed !== null && isGlobalIpv6(parsed);
  }

  const parsed = parseIpv4(address);

  return parsed !== null && isGlobalIpv4(parsed);
}

function destinationAddress(address: string): bigint | null {
  if (address.includes(":")) return parseIpv6(address);

  const ipv4 = parseIpv4(address);

  return ipv4 === null ? null : NAT64.network | ipv4;
}

export function externalAddressCheck(own: ReadonlyArray<string>): (address: string) => boolean {
  const local = new Set(own.map((address) => destinationAddress(address)));
  return (address) => isGlobalAddress(address) && !local.has(destinationAddress(address));
}

export function isExternalAddress(address: string, own: ReadonlyArray<string>): boolean {
  return own.length === 0 ? isGlobalAddress(address) : externalAddressCheck(own)(address);
}

export function withoutTrailingDot(hostname: string): string {
  let end = hostname.length;

  while (end > 0 && hostname[end - 1] === ".") end -= 1;

  return hostname.slice(0, end);
}

export const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isHttpsOrLoopback({ protocol, hostname }: Readonly<URL>): boolean {
  return protocol === "https:" || (protocol === "http:" && LOOPBACK_HOSTNAMES.has(hostname));
}

export function isLocalhostName(hostname: string): boolean {
  const name = withoutTrailingDot(hostname.toLowerCase());

  return name === "localhost" || name.endsWith(".localhost");
}

export function isIpLiteral(hostname: string): boolean {
  return hostname.startsWith("[") || IPV4_LITERAL.test(hostname);
}

export function isRefusedHost(hostname: string, own?: () => ReadonlyArray<string>): boolean {
  const isIpv6 = hostname.startsWith("[");

  if (!isIpLiteral(hostname)) return isLocalhostName(hostname);

  return !isExternalAddress(isIpv6 ? hostname.slice(1, -1) : hostname, own?.() ?? []);
}

export function resolveUrl(address: string, base?: string): URL | null {
  return URL.canParse(address, base) ? new URL(address, base) : null;
}

export function webUrlOf(address: string, base?: string): URL | null {
  const url = resolveUrl(address, base);

  if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) {
    return null;
  }

  url.username = "";
  url.password = "";

  return url;
}
