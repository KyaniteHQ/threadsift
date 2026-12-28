import { expect, it } from "vitest";

import { ownFamilyProblems } from "../tools/check-font-faces-css.ts";

const FALLBACKS = ["Cutive Fallback"];
const face = (rest: string) =>
  `@font-face { font-family: "Label"; src: url("./label.woff2"); ${rest} }`;

const LOCAL = '@font-face { font-family: "Near"; src: local("Georgia"); size-adjust: 102% }';

const problemsOf = (text: string) => ownFamilyProblems([{ path: "a.css", text }], FALLBACKS);

it.each([
  '.quote { font-family: "Literata Variable", Georgia, serif }',
  ".app { @media (width < 40rem) { .line { font-family: Cutive } } }",
  '.name { font: 600 1rem/1.2 "National Park Variable", sans-serif }',
  `${face("")} .label { font-family: "Label", sans-serif }`,
  `${LOCAL} ${face("").replace("Label", "Near")} .label { font-family: "Near", serif }`,
  '@font-face { font-family: Near; src: local("Georgia"), url("./near.woff2") } .label { font-family: Near, serif }',
])("refuses a face whose late arrival moves the text in %s", (text) => {
  expect(problemsOf(text)).toStrictEqual([expect.stringMatching(/^a\.css:1: .*fallback/u)]);
});

it.each([
  '.quote { font-family: Cutive, "Cutive Fallback", serif }',
  ".quote { font-family: var(--f-read) } .code { font: 1rem ui-monospace, monospace }",
  ".field { font: inherit; font-family: inherit }",
  `${face("ascent-override: 98%; descent-override: 11%")} .label { font-family: "Label", sans-serif }`,
  `${LOCAL} .label { font-family: "Near", serif }`,
])("accepts %s", (text) => {
  expect(problemsOf(text)).toStrictEqual([]);
});
