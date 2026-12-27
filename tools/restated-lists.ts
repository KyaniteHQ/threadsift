export interface SourceText {
  readonly path: string;
  readonly text: string;
}

interface Listed {
  readonly place: string;
  readonly members: ReadonlySet<string>;
}

const TEXT_LIST = /\[\s*(?:"[^"\n]*"\s*,?\s*){2,}\]/gu;

const MEMBER = /"(?<text>[^"\n]*)"/gu;

const ADDRESS_PART = /[.:/]|^localhost$/u;

const SHARED_MIN = 2;

function addressListsOf({ path, text }: SourceText): ReadonlyArray<Listed> {
  return [...text.matchAll(TEXT_LIST)].flatMap((list) => {
    const members = [...list[0].matchAll(MEMBER)].flatMap(({ groups }) => {
      const member = groups?.["text"] ?? "";

      return ADDRESS_PART.test(member) ? [member] : [];
    });
    const line = text.slice(0, list.index).split("\n").length;

    return members.length < SHARED_MIN
      ? []
      : [{ place: `${path}:${String(line)}`, members: new Set(members) }];
  });
}

export function restatedLists(sources: ReadonlyArray<SourceText>): ReadonlyArray<string> {
  const lists = sources.flatMap((source) => addressListsOf(source));

  return lists.flatMap((list, at) =>
    lists.slice(at + 1).flatMap((other) => {
      const shared = [...list.members].filter((member) => other.members.has(member));

      return shared.length < SHARED_MIN
        ? []
        : [
            `${other.place}: this list repeats ${shared.join(", ")} of the list at ${list.place}, and the two drift apart: export one of them and read it in both places`,
          ];
    }),
  );
}
