interface Statement {
  readonly index: number;
  readonly text: string;
}

interface Fetched {
  readonly index: number;
  readonly names: ReadonlyArray<string>;
  readonly isProgram: boolean;
}

const FETCH = /(?:^|[\s"'(])(?:curl|wget) /u;
const PIPED = /\b(?:curl|wget)\b[^\n|]*\|/u;
const PROGRAM_URL =
  /\/releases\/download\/|\.(?:AppImage|deb|js|mjs|pkg|py|rpm|sh|tar|tar\.\w+|tgz|txz|zip|zst)\b/u;
const WORD = String.raw`(?:"[^"]*"|'[^']*'|[^\s"'>|;&]+)+`;
const OUTPUT = new RegExp(
  String.raw`(?: -\w*[oO]| --output(?:-document)?| --dir)[ =]?(?<file>${WORD})|[^2&]>{1,2} ?(?<into>${WORD})`,
  "gu",
);
const URL_NAME = /https?:\/\/[^\s"']*\/(?<name>[^\s"'/?]+)/gu;
const PACK =
  /\b(?:npm|pnpm) pack (?:--\S+ )*["']?(?<scope>@[\w.-]+\/)?(?<name>[a-z][\w.-]*)(?:@(?<version>[^"'\s]+))?/u;
const RELEASE_FILES = /\bgh release download\b/u;
const PATTERN = /(?: -p| --pattern)[ =](?<file>\S+)/gu;
const PACKED_INSTALL =
  /\b(?:npm|pnpm) (?:add|i|install)\b[^\n]*\s(?<file>[^\s=]+\.tgz)["']?(?=\s|$)/u;
const USES =
  /\b(?:apt(?:-get)?|bash|bsdtar|bun|chmod|dpkg|install|node|npm|pnpm|python3?|rpm|sh|source|tar|unzip)\b/u;
const HASHES = /\b(?:sha(?:224|256|384|512)sum|shasum|openssl dgst|b2sum)\b/u;
const COMPARES = /(?:\s-\w*c\b|--check\b|\s={1,2}\s|\s!=\s)/u;
const LISTED = /\b(?:sha\d+sum|shasum|b2sum)\b[^\n]*(?:\s-\w*c|--check)\b/u;
const ASSIGNED = /\b(?<name>\w+)=(?<value>"[^"\n]*"|'[^'\n]*'|[^\s"']+)/gu;
const HEREDOC = /<<-?\s*["']?(?<end>\w+)/u;
const FETCHED_IN_CODE =
  /\bfetch\(\s*["'`][^"'`]*(?:\/releases\/download\/|\.(?:deb|sh|tar|tar\.\w+|tgz|zip)["'`])/gu;
const RUN_IN_CODE =
  /["'](?:curl|wget)["'][^;]*(?:\/releases\/download\/|\.(?:deb|sh|tar|tar\.\w+|tgz|zip)["'`])/gu;
const DATA = /\.(?:csv|html|json|md|txt|xml)$/u;
const HASHED_IN_CODE = /\bcreateHash\(|\bhash\(\s*"sha/u;

const bare = (word: string): string =>
  word.replaceAll(/["']/gu, "").replaceAll(/\$\{(\w+)\}/gu, "$$$1");

const lastPart = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

function statementsOf(text: string): ReadonlyArray<Statement> {
  const found = Array.from(text.matchAll(/(?:[^\n;&]|&(?!&)|(?<=&)&(?=[^\s&]))+/gu), (match) => ({
    index: match.index,
    text: match[0],
  }));

  return found.map(({ index, text: own }) => {
    const end = HEREDOC.exec(own)?.groups?.["end"];

    if (end === undefined) return { index, text: own };

    const rest = text.slice(index);
    const close = rest.search(new RegExp(String.raw`\n\s*${end}\b`, "u"));

    return { index, text: close === -1 ? own : rest.slice(0, close) };
  });
}

function fetchedBy({ index, text }: Statement): Fetched | null {
  const pack = PACK.exec(text)?.groups;

  if (pack !== undefined && !/--dry-run\b/u.test(text)) {
    const scope = (pack["scope"] ?? "").replace("@", "").replace("/", "-");
    const version = pack["version"];

    return {
      index: index + text.search(PACK),
      names: [
        bare(`${scope}${pack["name"] ?? ""}${version === undefined ? "" : `-${version}.tgz`}`),
      ],
      isProgram: true,
    };
  }

  const isRelease = RELEASE_FILES.test(text);

  if (!isRelease && (!FETCH.test(text) || PIPED.test(text))) return null;

  const outputs = Array.from(text.matchAll(OUTPUT), ({ groups }) =>
    bare(groups?.["file"] ?? groups?.["into"] ?? ""),
  ).filter((file) => !/^(?:-|https?:|\/dev\/)/u.test(file));
  const patterns = Array.from(text.matchAll(PATTERN), ({ groups }) => bare(groups?.["file"] ?? ""));
  const remote = Array.from(text.matchAll(URL_NAME), ({ groups }) => bare(groups?.["name"] ?? ""));
  const names = [...patterns, ...(outputs.length > 0 ? outputs : remote)].map((path) =>
    lastPart(path),
  );

  return {
    index: index + Math.max(0, text.search(/\b(?:curl|wget|gh)\b/u)),
    names,
    isProgram: isRelease || PROGRAM_URL.test(text),
  };
}

function namesOf(names: ReadonlyArray<string>, text: string): ReadonlyArray<string> {
  const values = new Map(
    Array.from(text.matchAll(ASSIGNED), ({ groups }) => [
      `$${groups?.["name"] ?? ""}`,
      lastPart(bare(groups?.["value"] ?? "")),
    ]),
  );

  return names.flatMap((name) => [name, values.get(name) ?? name]).filter((name) => name !== "");
}

const isRun = (statement: Statement, names: ReadonlyArray<string>): boolean =>
  names.some((name) => {
    const said = bare(statement.text);

    return said.includes(name) && USES.test(said.replaceAll(name, ""));
  });

const mentions = (statement: Statement, names: ReadonlyArray<string>): boolean =>
  names.some((name) => bare(statement.text).includes(name));

function isVerified(
  statements: ReadonlyArray<Statement>,
  names: ReadonlyArray<string>,
  after: number,
): boolean {
  const later = statements.filter(({ index }) => index > after);
  const checked = later.findIndex(
    (statement) =>
      HASHES.test(statement.text) &&
      COMPARES.test(statement.text) &&
      (mentions(statement, names) || (LISTED.test(statement.text) && namesOwnList(statement))),
  );
  const used = later.findIndex((statement) => isRun(statement, names));

  return checked !== -1 && (used === -1 || checked <= used);

  function namesOwnList({ text }: Statement): boolean {
    const list = /(?:-\w*c|--check)(?: --\S+)* (?<file>\S+)/u.exec(text)?.groups?.["file"];

    return (
      list !== undefined &&
      /^["']?(?:\w|\.\/)/u.test(list) &&
      !statements.some(
        (each) =>
          (FETCH.test(each.text) || RELEASE_FILES.test(each.text)) &&
          bare(each.text).includes(lastPart(bare(list))),
      )
    );
  }
}

function codeDownloads(text: string): ReadonlyArray<number> {
  if (HASHED_IN_CODE.test(text)) return [];

  return [FETCHED_IN_CODE, RUN_IN_CODE].flatMap((pattern) =>
    Array.from(text.matchAll(pattern), ({ index }) => index),
  );
}

export function uncheckedDownloads(text: string): ReadonlyArray<number> {
  const statements = statementsOf(text);
  const fetched = statements.flatMap((statement) => fetchedBy(statement) ?? []);
  const unchecked = fetched.filter(({ index, names, isProgram }) => {
    const all = namesOf(names, text);
    const isUsed = statements.some(
      (statement) => statement.index > index && !DATA.test(names[0] ?? "") && isRun(statement, all),
    );

    return (isProgram || isUsed) && !isVerified(statements, all, index);
  });
  const reported = fetched.flatMap(({ names }) => namesOf(names, text));
  const installed = statements.filter((statement) => {
    const file = PACKED_INSTALL.exec(statement.text)?.groups?.["file"];

    return file !== undefined && !reported.some((name) => bare(file).includes(name));
  });

  return [
    ...unchecked.map(({ index }) => index),
    ...installed.map(({ index, text: own }) => index + own.search(/\S/u)),
    ...codeDownloads(text),
  ];
}
