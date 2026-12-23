// Fetch and build what the packages are made of, as parts.json pins it: each
// repository by commit (git checks the content against it), the release's
// files by SHA-256. Needs git, npm, and Rust with the wasm32-wasip1 target.
//
//   node scripts/parts.mjs            # all
//   node scripts/parts.mjs panir      # some: libpandoc, pandadown, panir
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PINS = JSON.parse(readFileSync(join(ROOT, "parts.json"), "utf8"));
const LIB = join(ROOT, "packages/libpandoc");
const WASM = join(ROOT, "packages/libpandoc-wasm");
// the hosts of libpandoc's wasm folder that the package uses
const HOSTS = ["core.mjs", "node.mjs", "browser.mjs", "node-dir.mjs", "wasm-filter.mjs"];

const run = (cwd, command, ...args) => execFileSync(command, args, { cwd, stdio: ["ignore", "inherit", "inherit"] });

/** The repository `name` at its commit, in parts/NAME. */
function checkout(name) {
  const { repository, commit } = PINS[name];
  const dir = join(ROOT, "parts", name);
  if (!existsSync(join(dir, ".git"))) {
    mkdirSync(dir, { recursive: true });
    run(dir, "git", "init", "-q");
    run(dir, "git", "remote", "add", "origin", repository);
  }
  const head = () => execFileSync("git", ["rev-parse", "-q", "--verify", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();
  let at = null;
  try {
    at = head();
  } catch {
    // nothing checked out yet
  }
  if (at !== commit) {
    run(dir, "git", "fetch", "-q", "--depth", "1", "origin", commit);
    run(dir, "git", "checkout", "-q", "--detach", commit);
  }
  return dir;
}

/** A file of libpandoc's release, downloaded once, always checked. */
async function released(name, to) {
  const { repository, release, files } = PINS.libpandoc;
  const sha256 = (data) => createHash("sha256").update(data).digest("hex");
  if (existsSync(to) && sha256(readFileSync(to)) === files[name]) return;
  const url = `${repository}/releases/download/${release}/${name}`;
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  const data = Buffer.from(await answer.arrayBuffer());
  if (sha256(data) !== files[name]) throw new Error(`${url}: SHA-256 ${sha256(data)}, not the pinned ${files[name]}`);
  writeFileSync(to, data);
}

const PARTS = {
  async libpandoc() {
    const dir = checkout("libpandoc");
    mkdirSync(join(LIB, "host"), { recursive: true });
    for (const f of HOSTS) copyFileSync(join(dir, "wasm", f), join(LIB, "host", f));
    await released("libpandoc.wasm", join(WASM, "libpandoc.wasm"));
    await released("libpandoc-wasm-THIRD-PARTY-NOTICES.txt", join(WASM, "THIRD-PARTY-NOTICES.txt"));
  },
  async pandadown() {
    const dir = checkout("pandadown");
    // stripped (20 MB of debug information otherwise), the builder's paths
    // out of it; in its own build folder, whatever $CARGO_TARGET_DIR says
    const sysroot = execFileSync("rustc", ["--print", "sysroot"], { cwd: dir, encoding: "utf8" }).trim();
    const home = process.env.CARGO_HOME ?? join(homedir(), ".cargo");
    await promisify(execFile)("cargo", ["build", "--release", "--locked", "--target", "wasm32-wasip1",
      "--target-dir", "target", "--config", 'profile.release.strip="symbols"'],
      { cwd: dir, env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: [`--remap-path-prefix=${sysroot}=/rust`,
        `--remap-path-prefix=${home}=/cargo`,
        `--remap-path-prefix=${dir}=/pandadown`].join("\x1f") } });
    copyFileSync(join(dir, "target/wasm32-wasip1/release/pandadown.wasm"), join(LIB, "pandadown.wasm"));
    cpSync(join(dir, "THIRD-PARTY-NOTICES.md"), join(LIB, "host/pandadown-THIRD-PARTY-NOTICES.md"));
  },
  panir() {
    checkout("panir"); // a workspace of this repository: `npm ci` links it
  },
};

const asked = process.argv.slice(2);
for (const name of asked) if (!(name in PARTS)) throw new Error(`no part ${name}: ${Object.keys(PARTS).join(", ")}`);
await Promise.all(Object.keys(PARTS).filter((n) => !asked.length || asked.includes(n)).map((n) => PARTS[n]()));
