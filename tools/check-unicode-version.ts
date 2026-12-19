import { CASE_FOLDING_UNICODE_VERSION } from "../src/core/contract/case-folding-table.ts";

function releaseOf(version: string): readonly [major: number, minor: number] {
  const [major = 0, minor = 0] = version.split(".").map(Number);

  return [major, minor];
}

const runtimeVersion = process.versions["unicode"] ?? "0";
const [tableMajor, tableMinor] = releaseOf(CASE_FOLDING_UNICODE_VERSION);
const [runtimeMajor, runtimeMinor] = releaseOf(runtimeVersion);

if (runtimeMajor > tableMajor || (runtimeMajor === tableMajor && runtimeMinor > tableMinor)) {
  process.stderr.write(
    `Node ${process.version} knows Unicode ${runtimeVersion}, newer than the Unicode ${CASE_FOLDING_UNICODE_VERSION} of the case folding table: run tools/case-folding/build.ts with the newer UNICODE_VERSION\n`,
  );
  process.exit(1);
}
