// The README's examples: its js blocks, those of the page by their file's name.
import { readFileSync } from "node:fs";

const text = readFileSync(new URL("../../../README.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const blocks = [...text.matchAll(/^```js\n(.*?)^```$/gms)].map((m) => m[1]!);

/** A file of the page's: the block that begins with its name. */
export function pageFile(name: string): string {
  const block = blocks.find((b) => b.startsWith(`// ${name}\n`));
  if (!block) throw new Error(`the README has no ${name}`);
  return block;
}

/** The other blocks as one module: a line `CALL; // "value"` checks the value. */
export const module = ['import assert from "node:assert/strict";', ...blocks.filter((b) => !/^\/\/ \w+\.js\n/.test(b))].join("\n")
  .replace(/^(\S.*); \/\/ ("(?:[^"\\]|\\.)*"|\d+)$/gm, "assert.deepEqual($1, $2);");
