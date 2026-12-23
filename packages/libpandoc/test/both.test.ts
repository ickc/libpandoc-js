// What both engines can do, both ways: the same bytes, and filters told the
// same. pandoc here with pandadown's formats registered in it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { pandoc as url } from "libpandoc-wasm";
import { Conversion, Str } from "panir";
import type { AnyFilter } from "panir";

// @ts-expect-error (libpandoc's host has no types)
import { load as loadPandoc } from "../host/node.mjs";
import { load } from "../src/index.ts";
import type { FilterFunction, Options } from "../src/index.ts";
import { compile } from "../src/module.ts";
import { FORMATS, Pandadown } from "../src/pandadown.ts";
import { documents, texts } from "./corpus.ts";

const { sync } = await load();
const pandoc = await loadPandoc(fileURLToPath(url));
const pandadown = new Pandadown(await compile(new URL("../pandadown.wasm", import.meta.url)));
for (const name of FORMATS)
  pandoc.registerFormat(name, (input: string, context: never) => pandadown.answer(input, context));

/** What a call gives: its output, or its error's kind and message. */
function outcome(f: () => unknown): unknown {
  try {
    return f();
  } catch (e) {
    return [(e as { kind: string }).kind, (e as Error).message];
  }
}

const READ = ["pfm", "pandadown:commonmark", "pandadown:commonmark_x", "pandadown:gfm", "pfm-smart+hard_line_breaks"];
const WRITE = ["pandadown:html", "pfm", "pandadown:commonmark", "pandadown:commonmark_x", "pandadown:gfm-smart", "json"];
const LAYOUT: Options[] = [{}, { wrap: "none" }, { wrap: "preserve", "tab-stop": 8 }, { columns: 40, "tab-stop": 2 },
  { columns: 20, "preserve-tabs": true, sandbox: true }, { "tab-stop": 3, wrap: "auto", columns: 0 }];

test("a text: every way to read and to write, the options varied", () => {
  let n = 0;
  texts.forEach(([name, text]) => {
    for (let i = 0; i < 2; i++) {
      const options = { from: READ[n % READ.length]!, to: WRITE[n % WRITE.length]!, ...LAYOUT[Math.floor(n / WRITE.length) % LAYOUT.length] };
      n++;
      assert.deepEqual(outcome(() => sync.convert(text, options)), outcome(() => pandoc.convert(options, text)),
        `${name}: ${JSON.stringify(options)}`);
    }
  });
  assert.ok(n > 300);
});

test("awkward texts: every way to read and to write of each", () => {
  let n = 0;
  for (const [name, text] of texts.filter(([, t]) => t.length < 200))
    for (const from of READ) for (const to of WRITE) {
      const options = { from, to, ...LAYOUT[n++ % LAYOUT.length] };
      assert.deepEqual(outcome(() => sync.convert(text, options)), outcome(() => pandoc.convert(options, text)),
        `${name}: ${JSON.stringify(options)}`);
    }
});

test("a document: every way to write, the options varied", () => {
  documents.forEach((json, i) => {
    for (const to of WRITE) {
      const options = { from: "json", to, ...LAYOUT[i % LAYOUT.length] };
      const [ours, pandocs] = [sync.convert(json, options), pandoc.convert(options, json)];
      if (to === "json") assert.deepEqual(JSON.parse(ours as string), JSON.parse(pandocs), `document ${i}`);
      else assert.equal(ours, pandocs, `document ${i}: ${JSON.stringify(options)}`);
    }
  });
});

test("many texts", () => {
  const all = texts.map(([, text]) => text).filter((t) => t.length < 5000);
  for (const [from, options] of [["pfm", {}], ["pandadown:gfm", { "tab-stop": 2 }], ["pfm", { "preserve-tabs": true }]] as const)
    assert.deepEqual(sync.readMany(all, from, options), pandoc.readMany(all, { from, ...options })
      .map((doc: unknown) => sync.read(JSON.stringify(doc), "json")));
});

test("a filter: the same document, told the same conversion", () => {
  const upper: AnyFilter = { Str: (s) => Str(s.text.toUpperCase()) };
  let n = 0;
  for (const from of [...READ, "json", "PFM"]) for (const to of [...WRITE, "Pandadown:GFM"]) {
    const options = { from, to, ...LAYOUT[n++ % LAYOUT.length] };
    const text = from === "json" ? documents[0]! : "a *b* \"c\"";
    const [ours, pandocs]: Conversion[] = [];
    const told = { ours, pandocs };
    const look: FilterFunction = (_, conversion) => { told.ours = conversion; };
    const out = sync.convert(text, { ...options, filters: [look, upper] });
    const expected = pandoc.convertWithFilters(options, text, [(doc: unknown, context: Record<string, never>) => {
      // (pandoc's names of the files it keeps the input and output in)
      Object.assign(context["writer-options"]!["variables"], { outputfile: "-", sourcefile: ["-"] });
      told.pandocs = Conversion.fromContext(context, options);
      return JSON.parse(sync.convert(JSON.stringify(doc), { from: "json", to: "json", filters: [upper] }) as string);
    }]);
    assert.deepEqual(told.ours, told.pandocs, JSON.stringify(options));
    assert.equal(out, expected, JSON.stringify(options));
  }
});

test("an error: pandoc's kind and words", () => {
  for (const options of [{ from: "pfm+nope", to: "json" }, { from: "pandadown:gfm", to: "pandadown:commonmark-nope" },
    { from: "pfm", to: "pfm-grid_tables" }, { from: "pandadown:nope" }, { from: "pfm", to: "pandadown:nope" },
    { from: "pfm", to: "pandadown:html", standalone: true }])
    assert.deepEqual(outcome(() => sync.convert("a", options)), outcome(() => pandoc.convert(options, "a")));
});

test("pandadown:html is pandoc's html, with the options that make them the same", () => {
  const same = { "html-math-method": { method: "mathjax" }, wrap: "preserve", "syntax-highlighting": "none" };
  for (const [name, text] of texts) {
    const json = sync.convert(text, { from: "pfm", to: "json" });
    assert.equal(sync.convert(text, { from: "pfm", to: "pandadown:html" }),
      pandoc.convert({ from: "json", to: "html", ...same }, json), name);
  }
});
