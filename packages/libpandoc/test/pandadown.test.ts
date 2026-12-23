// pandadown's engine alone: what `load()` gives.
import assert from "node:assert/strict";
import { test } from "node:test";

import { Conversion, Para, parse, serialize, Str } from "panir";
import type { AnyFilter, Pandoc } from "panir";

import { load, PandocError } from "../src/index.ts";
import type { FilterFunction, Options } from "../src/index.ts";

const lib = await load();
const { sync } = lib;
const upper: AnyFilter = { Str: (s) => Str(s.text.toUpperCase()) };
const NEEDS = ', so it needs pandoc: load({ pandoc }), with pandoc from "libpandoc-wasm"';

/** An error of pandoc's kind, with this message. */
const fails = (kind: string, message: string) => (e: unknown) => {
  assert.ok(e instanceof PandocError, String(e));
  assert.deepEqual([e.kind, e.message], [kind, message]);
  return true;
};

test("convert: the methods asynchronous, and the same ones synchronous", async () => {
  const options = { from: "pfm", to: "pandadown:html" };
  assert.equal(await lib.convert("*hi*", options), "<p><em>hi</em></p>\n");
  assert.equal(sync.convert("*hi*", options), "<p><em>hi</em></p>\n");
  assert.equal(await lib.convert(new TextEncoder().encode("*é*"), options), "<p><em>é</em></p>\n");
  const doc = await lib.read("*hi*", "pfm");
  assert.deepEqual(doc, sync.read("*hi*", "pfm"));
  assert.equal(await lib.write(doc, "pfm"), "*hi*\n");
  assert.equal(sync.write(doc, "pfm"), "*hi*\n");
  assert.deepEqual(await lib.readMany(["*hi*", "*hi*"], "pfm"), [doc, doc]);
  assert.deepEqual(sync.readMany(["*hi*"], "pfm"), [doc]);
});

test("names: pfm, pandadown:NAME, bare ones without pandoc, json", () => {
  const convert = (from: string, to: string, text = "a ~~b~~ [c]{.d}") => sync.convert(text, { from, to });
  assert.equal(convert("pfm", "html"), convert("pandadown:pfm", "pandadown:html"));
  assert.equal(convert("PFM", "Pandadown:HTML"), convert("pfm", "html"));
  for (const name of ["commonmark", "commonmark_x", "gfm"]) {
    assert.equal(convert(name, "html"), convert(`pandadown:${name}`, "pandadown:html"));
    assert.equal(convert("pfm", name), convert("pfm", `pandadown:${name}`));
  }
  assert.equal(convert("commonmark+strikeout", "html", "~~b~~"), "<p><del>b</del></p>\n");
  const json = convert("pfm", "json") as string;
  assert.equal(convert("json", "json", json), json);
  assert.equal(convert("json", "html", json), convert("pfm", "html"));
});

test("names nobody has here are an error that says what to give", async () => {
  const refused = (options: Options, kind: string, message: string) =>
    assert.rejects(lib.convert("a", options), fails(kind, message));
  const [reader, writer] = ["PandocUnknownReaderError", "PandocUnknownWriterError"];
  await refused({ to: "html" }, reader, `Unknown input format 'markdown': pandadown doesn't read it${NEEDS}`);
  await refused({ from: "html", to: "pfm" }, reader, `Unknown input format 'html': pandadown doesn't read it${NEEDS}`);
  await refused({ from: "pandoc:gfm" }, reader, `Unknown input format 'pandoc:gfm': pandadown doesn't read it${NEEDS}`);
  await refused({ from: "pfm", to: "latex" }, writer, `Unknown output format 'latex': pandadown doesn't write it${NEEDS}`);
  await refused({ from: "pfm", to: "my.lua" }, writer, `Unknown output format 'my.lua': pandadown doesn't write it${NEEDS}`);
  await refused({ from: "pandadown:nope" }, reader, "Unknown input format 'pandadown:nope'");
  await refused({ from: "pfm", to: "pandadown:taskpaper" }, writer, "Unknown output format 'pandadown:taskpaper'");
  await refused({ from: "pfm+nope" }, "PandocFormatError", "Error parsing format 'pfm+nope': unknown extension \"nope\"");
  await refused({ from: "pandadown:html" }, "PandocFormatError",
    "Error parsing format 'pandadown:html': pandadown:html is written, not read");
  await refused({ from: "pfm", to: "pandadown:html+smart" }, "PandocFormatError",
    "Error parsing format 'pandadown:html+smart': pandadown:html has no extensions (+smart)");
  await refused({ from: 3 as unknown as string }, "PandocOptionError", "from: a format's name, not 3");
});

test("pandadown:html is a fragment: a whole page is an error that points to html", () => {
  for (const page of [{ standalone: true }, { template: "x" }, { "include-in-header": ["x"] }, { "include-before-body": ["x"] },
    { "include-after-body": ["x"] }, { "embed-resources": true }])
    assert.throws(() => sync.convert("a", { from: "pfm", to: "pandadown:html", ...page }), fails("PandocFormatError",
      "Error parsing format 'pandadown:html': pandadown:html is a fragment: html writes a whole page"));
  assert.equal(sync.convert("---\ntitle: T\n---\n\na", { from: "pfm", to: "pandadown:html" }), "<p>a</p>\n");
});

test("options: pandadown's, by pandoc's keys", () => {
  const text = "\ta\n\n1234 1234 1234\n1234";
  const convert = (options: Options) => sync.convert(text, { from: "commonmark", to: "commonmark", ...options });
  const code = "```\na\n```\n\n";
  assert.equal(convert({ columns: 9 }), `${code}1234 1234\n1234 1234\n`);
  assert.equal(convert({ wrap: "none" }), `${code}1234 1234 1234 1234\n`);
  assert.equal(convert({ wrap: "preserve" }), `${code}1234 1234 1234\n1234\n`);
  assert.equal(convert({ "tab-stop": 2, wrap: "none" }), "a\n\n1234 1234 1234 1234\n");
  const inCode = (options: Options) => sync.convert("```\na\tb\n```", { from: "pfm", to: "html", ...options });
  assert.match(inCode({}) as string, /a {3}b/);
  assert.match(inCode({ "preserve-tabs": true }) as string, /a\tb/);
  assert.match(inCode({ "tab-stop": 0 }) as string, /a\tb/);
  assert.equal(sync.convert("a", { reader: "pfm", writer: "json" }), sync.convert("a", { from: "pfm", to: "json" }));
  // nothing for pandadown to do
  assert.equal(convert({ sandbox: true, timeout: 1 }), convert({}));
  assert.equal(convert({ standalone: null, columns: null, filters: null, template: undefined }), convert({}));
});

test("an option pandadown doesn't have is an error naming it, none is ignored", () => {
  const refused = (options: Record<string, unknown>, message: string) =>
    assert.throws(() => sync.convert("a", { from: "pfm", to: "pfm", ...options }), fails("PandocOptionError", message));
  for (const key of ["standalone", "toc", "metadata", "input-files", "output-file", "untrusted", "tab_stop", "toString"])
    refused({ [key]: true }, `the option "${key}" isn't pandadown's${NEEDS}`);
  refused({ filters: ["citeproc"] }, `the filter "citeproc" is pandoc's${NEEDS}`);
  refused({ filters: [upper, { type: "lua", path: "a.lua" }] }, `the filter {"type":"lua","path":"a.lua"} is pandoc's${NEEDS}`);
  refused({ wrap: "x" }, 'wrap: "auto", "none" or "preserve", not "x"');
  refused({ columns: 1.5 }, "columns: a number, 0 or more, not 1.5");
  refused({ "tab-stop": -1 }, "tab-stop: a number, 0 or more, not -1");
  refused({ "preserve-tabs": 1 }, "preserve-tabs: true or false, not 1");
  refused({ sandbox: "yes" }, 'sandbox: true or false, not "yes"');
  refused({ timeout: "1" }, 'timeout: a number of seconds, not "1"');
  assert.throws(() => sync.convert("a", { from: "pfm", to: "pfm", filters: upper as never }),
    { name: "TypeError", message: "filters is a list, not one filter: filters: [filter]" });
  assert.throws(() => sync.convert("a", { from: "pfm", to: "pfm", filters: [upper, 3 as never] }),
    { name: "TypeError", message: "filters[1]: a filter object, a function or one of pandoc's own, not 3" });
});

test("what a method would ignore it refuses", async () => {
  await assert.rejects(lib.read("a", "pfm", { to: "html" }), { message: 'read doesn\'t take "to": it gives the document' });
  await assert.rejects(lib.read("a", "pfm", { "output-file": "x" }),
    { message: 'read doesn\'t take "output-file": it gives the document' });
  await assert.rejects(lib.readMany(["a"], "pfm", { columns: 3, filters: [] }),
    { message: 'readMany doesn\'t take "columns", "filters": it takes only the options that affect reading' });
  await assert.rejects(lib.readMany("a" as never), { message: "readMany takes a list of texts (read reads one)" });
  await assert.rejects(lib.write({ meta: {}, blocks: [] }, "pfm", { reader: "pfm" }),
    { message: 'write doesn\'t take "from": its input is the document' });
  await assert.rejects(lib.convert(null as never, { from: "pfm" }), { message: "the source is text, a string or bytes, not null" });
});

test("the source, as pandoc takes it: a byte order mark, carriage returns, Latin-1", () => {
  const convert = (source: string | Uint8Array) => sync.convert(source, { from: "pfm", to: "pfm" });
  assert.equal(convert("\uFEFF# a\r\nb\rc"), convert("# a\nbc"));
  assert.equal(convert(Uint8Array.of(0xef, 0xbb, 0xbf, 0x41)), "A\n");
  assert.equal(convert(Uint8Array.of(0x41, 0xe9)), "Aé\n");
  assert.throws(() => sync.convert("{", { from: "json" }), (e) => e instanceof PandocError && e.kind === "PandocParseError"
    && e.message.startsWith("JSON parse error: "));
});

test("a document's metadata: in the document, not in a fragment", () => {
  const text = "---\ntitle: T\n---\n\na";
  assert.deepEqual(Object.keys(sync.read(text, "pfm").meta), ["title"]);
  assert.equal(sync.convert(text, { from: "pfm", to: "pfm" }), "a\n");
  assert.equal(sync.write(sync.read(text, "pfm"), "commonmark_x"), "a\n");
});

test("read and write: the formats' defaults, and the options' own", () => {
  const doc = sync.read("*a*", null, { from: "pfm" });
  assert.equal(sync.write(doc), "<p><em>a</em></p>\n");
  assert.equal(sync.write(doc, null, { to: "gfm" }), "*a*\n");
  assert.throws(() => sync.read("a"), (e) => e instanceof PandocError && /'markdown'/.test(e.message));
  assert.deepEqual(sync.read("a", "pfm", { filters: [upper] }), sync.read("A", "pfm"));
});

test("readMany fails as the first text that can't be read", () => {
  assert.throws(() => sync.readMany([serialize({ meta: {}, blocks: [] }), "{"], "json"), (e) =>
    e instanceof PandocError && e.kind === "PandocParseError" && e.message.startsWith("reading input 1: JSON parse error: "));
});

test("filters: objects and functions, mixed, in order", async () => {
  const add = (text: string): FilterFunction => (doc) => { doc.blocks.push(Para([Str(text)])); };
  const replaced: FilterFunction = (doc) => ({ meta: {}, blocks: [...doc.blocks].reverse() });
  const convert = (filters: Options["filters"]) => lib.convert("a", { from: "pfm", to: "pfm", filters });
  assert.equal(await convert([]), "a\n");
  assert.equal(await convert([add("b"), upper, add("c")]), "A\n\nB\n\nc\n");
  assert.equal(await convert([add("b"), replaced]), "b\n\na\n");
  const doc = sync.read("a", "pfm");
  assert.equal(sync.write(doc, "pfm", { filters: [upper] }), "A\n");
  assert.equal(sync.write(doc, "pfm"), "a\n", "the caller's document is not changed");
});

test("a filter is told the conversion, each its own, and given the synchronous methods", () => {
  const told: Conversion[] = [];
  const look: FilterFunction = (_, conversion, given) => {
    assert.equal(given, sync);
    told.push(new Conversion(structuredClone({ ...conversion })));
    (conversion.readerOptions as Record<string, unknown>)["columns"] = "changed";
  };
  sync.convert("a", { from: "pfm-smart", writer: "pandadown:gfm", columns: 40, sandbox: true, toc: null, filters: [look, look] });
  const [, c] = told;
  assert.deepEqual([c!.format, c!.inputFormat, c!.outputFormat, c!.sandbox], ["gfm", "pfm-smart", "pandadown:gfm", true]);
  assert.deepEqual([c!.readerOptions!["columns"], c!.writerOptions!["columns"]], [40, 40]);
  assert.deepEqual(c!.options, { from: "pfm-smart", to: "pandadown:gfm", columns: 40, sandbox: true });
});

test("a filter reads fragments as the conversion reads its input", () => {
  const cells: AnyFilter = {
    CodeBlock: (block, ctx) => sync.read(block.text, ctx.conversion).blocks,
  };
  const convert = (from: string) => sync.convert("```\n~~a~~\n```", { from, to: "html", filters: [cells] });
  assert.equal(convert("gfm"), "<p><del>a</del></p>\n");
  assert.equal(convert("commonmark"), "<p>~~a~~</p>\n");
  // a conversion made by hand, or with what a JSON filter is told
  const read = (c: Conversion, text = "~~a~~") => sync.readMany([text], c)[0]!.blocks;
  const strikeout = sync.read("~~a~~", "gfm").blocks;
  const readerOptions = { "tab-stop": 4, "strip-comments": false, "track-changes": "accept-changes", columns: 3 };
  assert.deepEqual(read(new Conversion({ inputFormat: "gfm", readerOptions })), strikeout);
  assert.deepEqual(read(new Conversion({ options: { reader: "gfm", standalone: true } })), strikeout);
  assert.throws(() => read(new Conversion({ inputFormat: "gfm", readerOptions: { "strip-comments": true } })),
    fails("PandocOptionError", `the option "strip-comments" isn't pandadown's${NEEDS}`));
  // its tabs are kept, unless told
  const conversion = new Conversion({ inputFormat: "gfm" });
  assert.deepEqual(sync.read("`a\tb`", conversion), sync.read("`a\tb`", "gfm", { "preserve-tabs": true }));
  assert.deepEqual(sync.read("`a\tb`", conversion, { "preserve-tabs": false }), sync.read("`a\tb`", "gfm"));
});

test("what a filter throws comes out as it is", async () => {
  const thrown = { not: "an error" };
  const convert = (filter: FilterFunction | AnyFilter) => lib.convert("a", { from: "pfm", filters: [upper, filter] });
  await assert.rejects(convert(() => { throw thrown; }), (e) => e === thrown);
  const error = new RangeError("mine");
  await assert.rejects(convert({ Str: () => { throw error; } }), (e) => e === error);
});

test("a filter that returns no document, or a promise, is refused", async () => {
  const convert = (filter: unknown) => lib.convert("a", { from: "pfm", filters: [upper, filter as FilterFunction] });
  await assert.rejects(convert(async () => { throw new Error("late"); }), {
    name: "TypeError", message: "filters[1] returned a promise: a filter is synchronous, as pandoc calls it from "
      + "inside a run (its third argument has the library's synchronous methods)" });
  await assert.rejects(convert({ Str: async () => Str("b") }), /filter functions can't be async/);
  await assert.rejects(convert(() => "b"), { message: "filters[1] returned string, not a document" });
  await assert.rejects(convert(() => ({})), { message: "filters[1] returned an object that is not a document" });
});

test("a large document, in pieces", () => {
  const text = "Zażółć *gęślą* jaźń 😀.\n\n".repeat(20000);
  const html = sync.convert(text, { from: "pfm", to: "html" }) as string;
  assert.equal(html, "<p>Zażółć <em>gęślą</em> jaźń 😀.</p>\n".repeat(20000));
  const doc: Pandoc = parse(sync.convert(text, { from: "pfm", to: "json" }) as string);
  assert.equal(doc.blocks.length, 20000);
});
