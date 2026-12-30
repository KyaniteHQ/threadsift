import { describe, expect, it } from "vitest";

import { searchMarks, searchPiece } from "../src/core/contract/search-marks.ts";
import { searchTerms } from "../src/core/contract/search-terms.ts";

function marked(text: string, typed: string): ReadonlyArray<string> {
  return searchMarks(text, searchTerms(typed)).map(({ at, end }) => text.slice(at, end));
}

describe("the words a search found are marked in the text as it is written", () => {
  it.each([
    { text: "Fluß bei Köln und Café Noir", typed: "cafe koln", found: ["Köln", "Café"] },
    { text: "IŞIK almayan köşede; EKŞİ mayası", typed: "ışık ekşi", found: ["IŞIK", "EKŞİ"] },
    { text: "e\u0301cole ouverte", typed: "école", found: ["e\u0301cole"] },
    { text: "Κόσμος και ΧΡΌΝΟΣ", typed: "ΚΌΣΜΟΣ χρόνος", found: ["Κόσμος", "ΧΡΌΝΟΣ"] },
    { text: "Ёлка и йод", typed: "йод", found: ["йод"] },
    { text: "Kubernetes pods, the KUBE way", typed: "kube", found: ["Kubernetes", "KUBE"] },
    { text: "a soft\u00ADware update", typed: "software a", found: ["a", "soft\u00ADware"] },
    { text: "東京の地下鉄を一日で回る", typed: "地下鉄", found: ["地下鉄"] },
    { text: "日日是好日", typed: "日日", found: ["日日"] },
    { text: "ถ้าอยากกินส้มตำ", typed: "ส้มตำ", found: ["ส้มตำ"] },
    { text: "nothing here", typed: "zebra", found: [] },
  ])("$typed in $text", ({ text, typed, found }) => {
    expect(marked(text, typed)).toEqual(found);
  });
});

describe("a piece shows the first found word with the words around it", () => {
  it("stays on the line of the word and cuts between words", () => {
    const line = `${"before ".repeat(20)}checksum${" after".repeat(40)}`;
    const piece = searchPiece(`First line\n${line}\nLast line`, ["checksum"]);

    expect(piece).toMatch(/^…(?:before )+checksum(?: after)+…$/u);
    expect(piece?.length).toBeLessThan(200);
  });

  it("gives a short line whole, and nothing when no word is found", () => {
    expect(searchPiece("One\nThe restore drill\nThree", ["restore"])).toBe("The restore drill");
    expect(searchPiece("One", ["restore"])).toBeNull();
  });
});
