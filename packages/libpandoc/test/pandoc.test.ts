// pandoc's engine: when it is loaded, what it does, wasm filters in both engines.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { pandoc as url } from "libpandoc-wasm";
import { Para, Str, stringify } from "panir";
import type { AnyFilter } from "panir";

import { load, PandocError, StoppedError, wasmFilter } from "../src/index.ts";
import type { FilterFunction, ModuleSource, Options, Warning } from "../src/index.ts";
import { PANDOC_VERSION } from "../src/conversion.ts";
import { compile } from "../src/module.ts";
import { filterWasm } from "./wasm.ts";

const module = await compile(url);
const small = await load();
const lib = await load({ pandoc: module });
const dir = mkdtempSync(join(tmpdir(), "libpandoc-js-"));
after(() => {
  lib.close();
  rmSync(dir, { recursive: true });
});
const upper: AnyFilter = { Str: (s) => Str(s.text.toUpperCase()) };
const lua = join(dir, "exclaim.lua");
writeFileSync(lua, 'function Str(s) return pandoc.Str(s.text .. "!") end\n');

/** A source of pandoc's module that counts how often it is asked. */
function counted(give: () => ModuleSource | Promise<ModuleSource> = () => module) {
  const source = Object.assign(() => { source.calls++; return give(); }, { calls: 0 });
  return source;
}

test("pandoc's module is asked for at the first call that needs it, and once", async () => {
  const source = counted();
  using lib = await load({ pandoc: source });
  await lib.convert("a", { from: "pfm", to: "pandadown:html", filters: [upper], wrap: "none", "strip-comments": false });
  await lib.read("a", "pandadown:gfm");
  await lib.readMany(["a"], "pfm");
  await lib.write({ meta: {}, blocks: [] }, "pfm");
  await lib.convert('{"pandoc-api-version":[1,24],"meta":{},"blocks":[]}', { from: "json", to: "json" });
  await assert.rejects(lib.convert("a", { from: "pfm", to: "pandadown:html", standalone: true }), /is a fragment/);
  await assert.rejects(lib.convert("a", { from: "pandadown:nope" }), /Unknown input format 'pandadown:nope'/);
  assert.throws(() => lib.sync.convert("a"), { message: "pandoc isn't loaded: a synchronous method needs `await lib.loadPandoc()` before it" });
  assert.equal(source.calls, 0);
  const calls = [lib.convert("*a*"), lib.convert("a", { from: "pfm", to: "latex" }), lib.query("version"), lib.loadPandoc()];
  assert.deepEqual(await Promise.all(calls), ["<p><em>a</em></p>\n", "a\n", PANDOC_VERSION, undefined]);
  assert.equal(lib.sync.convert("*a*"), "<p><em>a</em></p>\n");
  assert.equal(source.calls, 1);
});

test("where the module may be: a URL, a path, bytes, a module, over HTTP; a failure is tried again", async () => {
  const bytes = readFileSync(url);
  const server = createServer((request, response) => {
    const found = request.url !== "/none";
    response.writeHead(found ? 200 : 404, request.url === "/typed" ? { "content-type": "application/wasm" } : {});
    response.end(found ? bytes : "");
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    for (const source of [url, url.href, fileURLToPath(url), bytes, new Uint8Array(bytes).buffer, `${at}/typed`, new URL(`${at}/plain`)])
      assert.ok(await compile(source as ModuleSource) instanceof WebAssembly.Module);
    let found = false;
    const source = counted(() => (found ? module : `${at}/none`));
    using lib = await load({ pandoc: source });
    await assert.rejects(lib.convert("a"), { message: `${at}/none: HTTP status 404` });
    found = true;
    assert.equal(await lib.convert("a"), "<p>a</p>\n");
    assert.equal(source.calls, 2);
  } finally {
    server.close();
  }
});

test("names, with pandoc: a bare one is pandoc's, pandadown's work with pandoc's", async () => {
  const text = "a $x$";
  assert.match(await lib.convert(text, { from: "commonmark_x", to: "html" }) as string, /<math /);
  assert.equal(await lib.convert(text, { from: "pandoc:commonmark_x", to: "pandoc:html" }), await lib.convert(text, { from: "commonmark_x" }));
  assert.equal(await lib.convert(text, { from: "commonmark_x", to: "pandadown:html" }),
    await lib.convert(text, { from: "pfm", to: "pandadown:html" }));
  assert.equal(await lib.convert("a[^1]\n\n[^1]: b", { from: "pfm", to: "latex" }), "a\\footnote{b}\n");
  const docx = await lib.convert("*a*", { from: "pfm", to: "docx" });
  assert.ok(docx instanceof Uint8Array && docx[0] === 0x50);
  assert.equal(await lib.convert(docx, { from: "docx", to: "pfm" }), "*a*\n");
  await assert.rejects(lib.convert("a", { from: "nope" }), (e) =>
    e instanceof PandocError && e.kind === "PandocUnknownReaderError" && e.message === "Unknown input format 'nope'");
  await assert.rejects(lib.convert("a", { to: "pandadown:html+smart" }), /pandadown:html has no extensions \(\+smart\)/);
});

test("an option pandadown doesn't have sends the conversion through pandoc", async () => {
  const text = "---\ntitle: T\n---\n\n# a\n\n[@b]\n";
  assert.equal(await lib.convert(text, { from: "pfm", to: "pfm", standalone: true }),
    "---\ntitle: T\n---\n\n# a\n\n[@b]\n");
  assert.match(await lib.convert(text, { from: "pfm", to: "html", standalone: true }) as string, /<title>T<\/title>/);
  assert.match(await lib.convert(text, { from: "pfm", to: "pandadown:commonmark_x", filters: ["citeproc"] }) as string, /\(\*\*b\?\*\*\)/);
  assert.match(await lib.convert(text, { from: "pfm", to: "pfm", filters: ["citeproc"] }) as string, /\(\*\*b\?\*\*\)/);
  await assert.rejects(lib.convert("a", { from: "pfm", to: "pfm", nope: 1 }), (e) =>
    e instanceof PandocError && e.kind === "PandocOptionError" && /Unknown option "nope"/.test(e.message));
  // a page that only pandoc's own files ask for
  await assert.rejects(lib.convert("a", { from: "pfm", to: "pandadown:html", "fail-if-warnings": false, template: "x" }),
    /pandadown:html is a fragment: html writes a whole page/);
});

test("read, readMany, write, query", async () => {
  const doc = await lib.read("*a*", "rst");
  assert.deepEqual(doc, await small.read("*a*", "pfm"));
  assert.equal(await lib.write(doc, "org"), "/a/\n");
  assert.deepEqual(await lib.readMany(["*a*", "/a/"], "org").then((docs) => docs.map((d) => stringify(d))), ["a", "a"]);
  await assert.rejects(lib.readMany(["a", "\\begin{a}"], "latex"), (e) => e instanceof PandocError
    && e.kind === "PandocParseError" && e.message.startsWith("reading input 1: "));
  assert.equal(await lib.query("version"), PANDOC_VERSION);
  assert.ok((await lib.query("output-formats") as string[]).includes("docx"));
  await assert.rejects(small.query("version"), /only pandoc does this, so it needs pandoc/);
  await assert.rejects(small.loadPandoc(), PandocError);
  await assert.rejects(lib.convert(null), { message: "the source is text, a string or bytes, not null" });
});

test("pandoc's warnings, from every method, also of a call that fails", async (t) => {
  const told: Warning[] = [];
  using lib = await load({ pandoc: module, onWarning: (w) => told.push(w) });
  const types = () => told.splice(0).map((w) => w.type);
  await lib.convert("[@a]", { filters: ["citeproc"] });
  assert.deepEqual(told.splice(0), [{ type: "CiteprocWarning", verbosity: "WARNING", pretty: "Citeproc: citation a not found",
    message: "[CiteprocWarning] Citeproc: citation a not found" }]);
  lib.sync.convert("![a](b.png)", { to: "docx" });
  assert.deepEqual(types(), ["CouldNotFetchResource"]);
  await lib.write(await lib.read("\\input{x}", "latex"), "docx");
  await lib.readMany(["a", "\\input{x}"], "latex");
  assert.deepEqual(types(), ["CouldNotLoadIncludeFile", "CouldNotLoadIncludeFile"]);
  await assert.rejects(lib.convert("\\input{x}", { from: "latex", "fail-if-warnings": true }), PandocError);
  assert.match(told[0]!.message, /^\[CouldNotLoadIncludeFile\] Could not load include file x.tex at - line 1/);
  told.length = 0;
  // (information is no warning: a page without a title)
  await lib.convert("a", { standalone: true });
  await lib.convert("a", { from: "pfm", to: "pfm" });
  assert.deepEqual(told, []);

  const warn = t.mock.method(console, "warn", () => {});
  using plain = await load({ pandoc: module });
  await plain.convert("[@a]", { filters: ["citeproc"] });
  assert.deepEqual(warn.mock.calls.map((c) => c.arguments), [["pandoc: [CiteprocWarning] Citeproc: citation a not found"]]);
});

test("files: none, but the directories that Node opens", async () => {
  writeFileSync(join(dir, "in.md"), "*a*");
  using opened = await load({ pandoc: module, preopens: { "/work": dir } });
  assert.equal(await opened.convert(null, { from: "pfm", to: "plain", "input-files": ["/work/in.md"] }), "a\n");
  assert.equal(await opened.convert("*a*", { "output-file": "/work/out.html" }), "");
  assert.equal(readFileSync(join(dir, "out.html"), "utf8"), "<p><em>a</em></p>\n");
  await assert.rejects(lib.convert(null, { "input-files": ["/work/in.md"] }), PandocError);
  await assert.rejects(load({ files: {} }), { message: "files are a page's: in Node, preopens" });
});

test("files' names: pandadown rebases links and reads each file's metadata, as pandoc does", async () => {
  mkdirSync(join(dir, "notes"), { recursive: true });
  mkdirSync(join(dir, "trees"), { recursive: true });
  writeFileSync(join(dir, "notes/a.md"), "---\na: 1\n---\n\n![w](wren.jpg) ![o][oak] [up](../map.pdf) [u](https://example.org/) [h](#x)\n");
  // (no final line ending)
  writeFileSync(join(dir, "trees/b.md"), "---\nb: 2\n---\n\n![beech](beech.jpg)\n\n[oak]: oak.jpg");
  using opened = await load({ pandoc: module, preopens: { "/work": dir } });
  for (const files of [["/work/notes/a.md"], ["/work/notes/a.md", "/work/trees/b.md"]]) {
    const read = async (from: string) => JSON.parse(await opened.convert(null, { from, to: "json", "input-files": files }) as string);
    const format = "commonmark_x+rebase_relative_paths";
    const theirs = await read(format);
    assert.deepEqual(await read(`pandadown:${format}`), theirs);
    assert.match(JSON.stringify(theirs), /"\/work\/notes\/wren\.jpg"/);
    const pfm = await read("pfm+rebase_relative_paths");
    assert.match(JSON.stringify(pfm.blocks), /"\/work\/notes\/wren\.jpg"/);
    if (files.length === 2) {
      assert.match(JSON.stringify(pfm.blocks), /"\/work\/trees\/oak\.jpg".*"\/work\/trees\/beech\.jpg"/);
      assert.deepEqual(Object.keys(pfm.meta), ["a", "b"]);
    }
  }
});

test("filters: this process's and pandoc's, in order; the synchronous methods inside a run", async () => {
  using opened = await load({ pandoc: module, preopens: { "/work": dir } });
  const add: FilterFunction = (doc, conversion, sync) => {
    assert.equal(sync.convert("*b*", { to: "plain" }), "b\n");
    doc.blocks.push(Para([Str(sync.write(sync.read("c", conversion), "plain", { filters: [upper] }) as string)]));
  };
  const convert = (filters: Options["filters"]) => opened.convert("a", { from: "pfm", to: "plain", wrap: "preserve", filters });
  assert.equal(await convert([upper, add]), "A\n\nC\n");
  assert.equal(await convert([upper, "/work/exclaim.lua", add, add, { type: "lua", path: "/work/exclaim.lua" }, upper]),
    "A!!\n\nC\n!\n\nC\n!\n".replace(/C\n!/g, "C\n!"));
  await assert.rejects(convert([{ type: "callback" }]), { message: 'filters[0]: a function is given as it is, not as a "callback"' });
  await assert.rejects(convert([upper, 3 as never]), { message: "filters[1]: a filter object, a function or one of pandoc's own, not 3" });
});

test("what a filter throws comes out as it is, from pandoc's engine too", async () => {
  const convert = (filter: unknown) => lib.convert("a", { to: "latex", filters: [upper, filter as FilterFunction] });
  for (const thrown of [new RangeError("mine"), { not: "an error" }, "text", undefined])
    await assert.rejects(convert(() => { throw thrown; }), (e) => e === thrown);
  // of a call it made: pandoc's error
  await assert.rejects(convert(((_, __, sync) => { sync.read("a", "nope"); }) satisfies FilterFunction), (e) =>
    e instanceof PandocError && e.kind === "PandocUnknownReaderError");
  // one it caught is no failure
  assert.equal(await convert(((_, __, sync) => { try { sync.read("a", "nope"); } catch { /* */ } }) satisfies FilterFunction), "A\n");
  await assert.rejects(convert(async () => {}), /^TypeError: filters\[1\] returned a promise/);
  await assert.rejects(convert({ Str: async () => Str("b") }), /filter functions can't be async/);
  await assert.rejects(convert(() => ({ meta: {}, blocks: [3] })), { name: "ASTTypeError" });
  assert.equal(await convert(upper), "A\n");
});

test("an instance that stopped: a StoppedError, then the next asynchronous call loads a new one", async () => {
  const source = counted();
  using lib = await load({ pandoc: source });
  // an instance that traps where it calls a filter, as one out of memory does anywhere
  const { instantiate } = WebAssembly;
  WebAssembly.instantiate = (async (module: WebAssembly.Module, imports: { libpandoc: object }) => {
    Object.assign(imports.libpandoc, { filter() { throw new WebAssembly.RuntimeError("unreachable"); } });
    return instantiate(module, imports as never);
  }) as unknown as typeof instantiate;
  await lib.loadPandoc();
  WebAssembly.instantiate = instantiate;
  await assert.rejects(lib.convert("a", { filters: [upper] }), (e) => e instanceof StoppedError && /unreachable/.test(e.message));
  assert.throws(() => lib.sync.convert("a"), /pandoc isn't loaded/);
  assert.equal(lib.sync.convert("a", { from: "pfm", to: "pfm" }), "a\n");
  assert.deepEqual(await Promise.all([lib.convert("a", { filters: [upper] }), lib.convert("b")]), ["<p>A</p>\n", "<p>b</p>\n"]);
  assert.equal(source.calls, 1, "the module is compiled already");
});

test("close: what needs pandoc fails after it, also a call that waits", async () => {
  const lib = await load({ pandoc: module });
  assert.equal(await lib.convert("a"), "<p>a</p>\n");
  lib.close();
  await assert.rejects(lib.convert("a"), { message: "pandoc was closed: load the library again" });
  assert.equal(await lib.convert("a", { from: "pfm", to: "pfm" }), "a\n");
  const other = await load({ pandoc: module });
  const waiting = other.convert("a");
  other[Symbol.dispose]();
  await assert.rejects(waiting, /pandoc was closed/);
  (await load()).close();
});

test("wasm filters, in both engines", async (t) => {
  const bytes = filterWasm();
  const filter = (what: string, ask: unknown = "") =>
    wasmFilter(bytes, { name: "filter.wasm", env: { DO: what, ASK: JSON.stringify(ask) } });
  const ways: [string, typeof lib, Options][] = [["pandadown", small, {}], ["pandadown, pandoc given", lib, {}],
    ["pandoc", lib, { "fail-if-warnings": false }]];
  const options = { from: "pfm", to: "pandadown:commonmark" };
  /** What a filter wrote into its code block. */
  const wrote = async (lib_: typeof lib, more: Options, f: Awaited<ReturnType<typeof filter>>) => {
    const { blocks: [block] } = await lib_.read("hi", "pfm", { ...more, filters: [f] });
    return block?.t === "CodeBlock" ? block.text : assert.fail(JSON.stringify(block));
  };

  for (const [name, lib_, more] of ways) await t.test(name, async () => {
    const exclaim: AnyFilter = { Str: (s) => Str(s.text + "!") };
    const convert = (...filters: NonNullable<Options["filters"]>) => lib_.convert("hi", { ...options, ...more, filters });
    assert.equal(await convert(await filter("upper"), exclaim), "HI!\n");
    assert.equal(await convert(exclaim, await filter("upper")), "hi!\n");
    await assert.rejects(convert(await filter("fail")), /^Error: filter\.wasm exited with status 3/);
    await assert.rejects(convert(upper, await filter("junk")), /^Error: filters\[1\] wrote what is not a document/);
    // calls of pandoc: this library's engines, by its names, without files
    const read = { options: { from: "pfm", "strip-comments": false, "track-changes": "accept" }, inputs: ["~~hi~~"] };
    assert.match(await wrote(lib_, more, await filter("read_many", read)), /^ok: \[\{.*"Strikeout"/);
    assert.equal(await wrote(lib_, more, await filter("convert", { from: "pandadown:gfm", to: "pandadown:html" })),
      "ok: <p><del>hi</del></p>\n");
    assert.equal(await wrote(lib_, more, await filter("query", { query: "version" })), `ok: "${PANDOC_VERSION}"`);
    assert.match(await wrote(lib_, more, await filter("convert", { from: "pandadown:nope" })), /^PandocUnknownReaderError: /);
    assert.match(await wrote(lib_, more, await filter("read_many", { options: { from: "json" }, inputs: ["{"] })),
      /^ok: \[\{"error":\{.*PandocParseError/);
  });

  await t.test("pandoc's formats and options, once it is loaded; no files", async () => {
    await lib.loadPandoc();
    assert.equal(await wrote(lib, {}, await filter("convert", { from: "rst", to: "latex" })), "ok: \\textasciitilde\\textasciitilde hi\\textasciitilde\\textasciitilde{}\n");
    assert.match(await wrote(lib, {}, await filter("convert", { from: "rst", to: "latex", filters: ["a.lua"] })),
      /^PandocOptionError: .*not allowed for untrusted/);
    assert.match(await wrote(small, {}, await filter("convert", { from: "rst" })), /^PandocUnknownReaderError: .*needs pandoc/);
  });

  await t.test("told the same in both", async () => {
    const f = await filter("tell");
    const lines = (told: string) => told.split("\n").map((line) => {
      const [, name, json] = /^(PANDOC_\w+_OPTIONS)=(.*)$/.exec(line) ?? [];
      return name ? [name, JSON.parse(json!) as unknown] : line;
    });
    const [ours, given, pandocs] = await Promise.all(ways.map(([, lib_, more]) => wrote(lib_, more, f)));
    assert.deepEqual(lines(ours!), lines(pandocs!));
    assert.equal(ours, given);
    for (const line of ["filter.wasm json", `PANDOC_VERSION=${PANDOC_VERSION}`, "PANDOC_INPUT_FORMAT=pfm", "PANDOC_SANDBOX=false"])
      assert.ok(ours!.split("\n").includes(line), line);
  });
});
