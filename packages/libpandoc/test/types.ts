// The outputs' types: checked by `npm run check`, never run.
import { Str } from "panir";
import type { Pandoc } from "panir";

import type { Libpandoc, Options } from "../src/index.ts";

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/** Compiles only when the value's type is `T` itself: `is<string>()(value)`. */
const is = <T>() => <V>(_: V, ..._same: Same<T, V> extends true ? [] : ["not that type"]) => {};
type Either = string | Uint8Array;

export async function types(lib: Libpandoc, doc: Pandoc, options: Options, to: string, either: "docx" | "html") {
  const { sync } = lib;
  is<string>()(await lib.convert("a"));
  is<string>()(await lib.convert("a", {}));
  is<string>()(await lib.convert("a", { from: "docx" }));
  is<string>()(await lib.convert("a", { to: "latex", columns: 40, filters: [{ Str: (s) => Str(s.text) }, "citeproc"] }));
  // (in a filter written in place, the nodes have their types)
  sync.convert("a", { filters: [(doc, conversion, given) => { given.write(doc, conversion.format); }, { Header: (h) => { h.level++; } }] });
  is<string>()(sync.convert("a", { filters: [{ traverse: "topdown", Div: (d) => { d.content.pop(); } }] }));
  is<string>()(await lib.convert("a", { to: null, "input-files": ["docx"] }));
  is<Uint8Array>()(await lib.convert("a", { to: "docx" }));
  is<Uint8Array>()(await lib.convert("a", { from: "pfm", to: "docx+styles", toc: true }));
  is<Uint8Array>()(sync.convert("a", { to: "pandoc:epub3-raw_html" }));
  is<Uint8Array>()(sync.convert("a", { writer: "PPTX" }));
  is<string>()(sync.convert("a", { to: "pandadown:html" }));
  is<string>()(sync.convert("a", { to: "docx.lua" }));
  is<Either>()(sync.convert("a", { to }));
  is<Either>()(sync.convert("a", { to: either }));
  is<Either>()(sync.convert("a", options));
  is<Either>()(sync.convert("a", { ...options, wrap: "none" }));

  is<string>()(await lib.write(doc));
  is<string>()(await lib.write(doc, "latex"));
  is<Uint8Array>()(await lib.write(doc, "odt", { toc: true }));
  is<Uint8Array>()(sync.write(doc, "docx+styles"));
  is<Uint8Array>()(sync.write(doc, null, { to: "docx" }));
  is<Uint8Array>()(sync.write(doc, null, { writer: "docx" }));
  is<Uint8Array>()(sync.write(doc, "docx", options));
  is<Either>()(sync.write(doc, to));
  is<Either>()(sync.write(doc, undefined, options));

  // @ts-expect-error (what `is` is for)
  is<string>()(sync.write(doc, "docx"));
  // @ts-expect-error (pandoc's words are still checked)
  sync.convert("a", { wrap: "nome" });
}
