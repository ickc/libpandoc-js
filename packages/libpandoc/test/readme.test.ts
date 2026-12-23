// The README's examples run, in a folder with the package installed. (Those of
// the page: browsers.ts.)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { module } from "./readme.ts";
import { filterWasm } from "./wasm.ts";

test("the README's examples", () => {
  assert.equal(module.match(/^assert\.deepEqual/gm)?.length, 9);
  const dir = mkdtempSync(join(tmpdir(), "libpandoc-js-readme-"));
  try {
    symlinkSync(fileURLToPath(new URL("../../../node_modules", import.meta.url)), join(dir, "node_modules"), "junction");
    writeFileSync(join(dir, "filter.wasm"), filterWasm());
    writeFileSync(join(dir, "a.md"), "*hi*");
    writeFileSync(join(dir, "readme.mjs"), module);
    execFileSync(process.execPath, ["--no-warnings", "readme.mjs"], { cwd: dir, stdio: ["ignore", "inherit", "inherit"] });
  } finally {
    rmSync(dir, { recursive: true });
  }
});
