// What the tests convert: the Markdown files of this repository and of its
// parts, panir's corpus, and texts made to be awkward.
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** Markdown texts by name. */
export const texts: [name: string, text: string][] = [
  ...globSync(["*.md", "parts/*/**/*.md"], { cwd: ROOT, exclude: (f) => /node_modules|target|\.pixi/.test(String(f)) })
    .sort().map((f): [string, string] => [f, readFileSync(ROOT + f, "utf8")]),
  ["empty", ""],
  ["blank lines", "\n\n \n"],
  ["no end of line", "a  "],
  ["an open fence", "```\na\n\n"],
  ["a backslash at the end", "a\\"],
  ["tabs", "\ta\n\n- b\n\n\tc\n\n1.\td\n\n```\n\te\tf\n é\tg\n漢字\th\n😀\ti\n```\n\n`j\tk`\n\n|\tl\t|\n|---|\n|\tm\t|\n"],
  ["wide", "漢字かな交じり文を折り返す。 ".repeat(20) + "\n\n" + "Ünïcode 😀 e\u0301 ﬁ ".repeat(20)
    + "\n\n| 漢字 | b |\n|:--|--:|\n| かな | 漢字かな交じり文 |\n"],
  ["carriage returns", "# a\r\n\r\nb\rc\r\n"],
  ["marks", "\uFEFFa\uFEFF b\u00a0c\u200bd\u2028e\n"],
  ["controls", "a\u0000b\u0001c\u001b\u007f\u0085\n"],
  ["metadata", "---\ntitle: \"*T*\"\nz: [1, true, null]\na: {b: |\n  c}\n---\n\nd\n"],
  ["metadata that is a map", "---\nz:\n  y: 1\n  x: true\ntitle: T *t*\n---\n\nd\n"],
  ["long lines", ("lorem ipsum *dolor sit* amet [consectetur](https://example.org/a) `adipiscing elit` ".repeat(12) + "\n\n").repeat(4)],
  ["citations", "See [@a, p. 3; -@b] and @c. \"Quoted\" -- 'text'... $x^2$\n"],
];

/** Documents, as pandoc's JSON. */
export const documents: string[] = ["arbitrary.jsonl", "pandoc.jsonl"].flatMap((f) =>
  readFileSync(`${ROOT}parts/panir/corpus/${f}`, "utf8").split("\n").filter((l) => l));
