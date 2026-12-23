// filter.rs, compiled: a wasm filter for the tests.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function filterWasm(): Buffer<ArrayBuffer> {
  const dir = mkdtempSync(join(tmpdir(), "libpandoc-js-filter-"));
  try {
    const wasm = join(dir, "filter.wasm");
    execFileSync("rustc", ["--target", "wasm32-wasip1", "--edition", "2024", "-Cstrip=symbols", "-o", wasm,
      fileURLToPath(new URL("filter.rs", import.meta.url))]);
    return readFileSync(wasm);
  } finally {
    rmSync(dir, { recursive: true });
  }
}
