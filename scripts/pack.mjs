// The packages as npm takes them, in FOLDER, tried: installed in an empty
// folder and run. `npm run build` first.
//
//   node scripts/pack.mjs FOLDER
//
// panir too when npm doesn't have the version asked for: only a rehearsal
// goes on without it (scripts/release-check.mjs).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { onNpm } from "./npm.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const npm = (cwd, ...args) => execFileSync("npm", args, { cwd, stdio: ["ignore", "inherit", "inherit"] });
if (!process.argv[2]) throw new Error("usage: node scripts/pack.mjs FOLDER");
const folder = resolve(process.argv[2]);
mkdirSync(folder, { recursive: true });
if (readdirSync(folder).length) throw new Error(`${folder} is not empty`);
npm(root, "pack", "-w", "libpandoc-wasm", "-w", "libpandoc", "--pack-destination", folder);

const { dependencies } = JSON.parse(readFileSync(join(root, "packages/libpandoc/package.json"), "utf8"));
const empty = mkdtempSync(join(tmpdir(), "libpandoc-js-pack-"));
try {
  if (!onNpm(`panir@${dependencies.panir}`)) npm(root, "pack", "-w", "panir", "--pack-destination", empty);
  writeFileSync(join(empty, "package.json"), '{ "private": true, "type": "module" }');
  const files = [folder, empty].flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith(".tgz")).map((f) => join(dir, f)));
  npm(empty, "install", "--no-audit", "--no-fund", ...files);
  writeFileSync(join(empty, "try.js"), `
import assert from "node:assert/strict";
import { load } from "libpandoc";
import { pandoc } from "libpandoc-wasm";
import { Str } from "panir";

const lib = await load({ pandoc });
const filters = [{ Str: (s) => Str(s.text.toUpperCase()) }];
assert.equal(await lib.convert("*hi*", { from: "pfm", to: "pandadown:html", filters }), "<p><em>HI</em></p>\\n");
assert.equal(await lib.convert("*hi*", { from: "pfm", to: "latex", filters }), "\\\\emph{HI}\\n");
console.log("installed and run");
`);
  execFileSync(process.execPath, ["--no-warnings", "try.js"], { cwd: empty, stdio: "inherit" });
} finally {
  rmSync(empty, { recursive: true });
}
