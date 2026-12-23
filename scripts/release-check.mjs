// What must hold before a release: the versions agree, the changelog has the
// version's entry (written to NOTES), a tag is that version, and npm has the
// panir that libpandoc depends on. Prints what the workflow reads.
//
//   node scripts/release-check.mjs NOTES [vVERSION]
import { readFileSync, writeFileSync } from "node:fs";

import { onNpm } from "./npm.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const stop = (why) => { console.error(why); process.exit(1); };
const [notes, tag] = process.argv.slice(2);
if (!notes) stop("usage: node scripts/release-check.mjs NOTES [vVERSION]");

const lib = JSON.parse(read("packages/libpandoc/package.json"));
const wasm = JSON.parse(read("packages/libpandoc-wasm/package.json"));
const version = lib.version;
if (wasm.version !== version || lib.devDependencies["libpandoc-wasm"] !== version)
  stop(`libpandoc is ${version}, libpandoc-wasm ${wasm.version}, and libpandoc asks for ${lib.devDependencies["libpandoc-wasm"]}`);
if (tag && tag !== `v${version}`) stop(`the tag is ${tag}, but the packages are ${version}`);

const entry = read("CHANGELOG.md").split(/^## /m).slice(1).find((e) => e.split(/\s/, 1)[0] === version);
if (!entry) stop(`CHANGELOG.md has no entry for ${version}`);
const [title, ...text] = entry.split("\n");
if (tag && !/\(\d{4}-\d\d-\d\d\)/.test(title)) stop(`CHANGELOG.md's entry for ${version} has no date`);
writeFileSync(notes, text.join("\n").trim() + "\n");

const panir = `panir@${lib.dependencies.panir}`;
if (!onNpm(panir)) {
  const why = `npm has no ${panir}, which libpandoc depends on: publish panir first`;
  if (tag) stop(why);
  console.error(`::warning::${why}`);
}
console.log(`version=${version}\nprerelease=${version.includes("-")}`);
