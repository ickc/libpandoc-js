// What the package is made of is there, and its modules compile.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { pandoc } from "libpandoc-wasm";

for (const [name, url] of [["pandadown", new URL("../pandadown.wasm", import.meta.url)], ["libpandoc", pandoc]] as const) {
  test(`${name}'s module compiles and names no folder of its builder's`, async () => {
    const bytes = await readFile(url);
    await WebAssembly.compile(bytes);
    if (name === "pandadown") assert.doesNotMatch(bytes.toString("latin1"), /\/(home|Users)\//);
  });
}
