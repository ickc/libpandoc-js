// The library's methods, and what each does.

import { Conversion, fromJSON, parse, serialize } from "panir";
import type { Pandoc } from "panir";

import { contextOf, READ_MANY, readOptions } from "./conversion.ts";
import { messageOf, PandocError } from "./errors.ts";
import { members, run } from "./filters.ts";
import { checkFragment, checkPandadown, engineOf, given, refuse } from "./options.ts";
import type { Given, Options } from "./options.ts";
import type { Pandadown } from "./pandadown.ts";

/** A text: a string, or its bytes in UTF-8. */
export type Source = string | Uint8Array;

/** The library's methods, synchronous: a filter's third argument, and `lib.sync`. */
export class Sync {
  readonly #pandadown: Pandadown;

  constructor(pandadown: Pandadown) {
    this.#pandadown = pandadown;
  }

  /** `Libpandoc.convert`, synchronous. */
  convert(source: Source, options?: Options): string | Uint8Array {
    const opts = given(options);
    checkFragment(opts);
    const from = opts.from ?? "markdown";
    const to = opts.to ?? "html";
    const reader = engineOf(from, "read");
    const writer = engineOf(to, "write");
    checkPandadown(opts);
    const filters = members((opts["filters"] ?? []) as unknown[]);
    const pandadown = this.#pandadown;
    const input = reader === "json" ? textOf(source) : lines(textOf(source), opts) + "\n";
    if (!filters.length && reader === "pandadown" && /^(pandadown:)?html$/i.test(to))
      return ended(pandadown.html(input, from, reading(opts)));

    let doc = reader === "json" ? parseInput(input) : undefined;
    let json = reader === "json" ? "" : pandadown.read(input, from, reading(opts));
    if (filters.length) doc = run(filters, doc ?? decode(json), contextOf(opts, from, to), opts, this);
    if (doc) json = serialize(doc);
    return ended(writer === "json" ? json : pandadown.write(json, to, writing(opts)));
  }

  /** `Libpandoc.read`, synchronous. */
  read(source: Source, from?: string | Conversion | null, options?: Options): Pandoc {
    if (from instanceof Conversion) return this.readMany([source], from, options)[0]!;
    const opts = given(options);
    refuse(opts, (k) => k === "to" || k === "output-file", "read", "it gives the document");
    if (from) opts.from = from;
    return decode(this.convert(source, { ...opts, to: "json" }) as string);
  }

  /** `Libpandoc.readMany`, synchronous. */
  readMany(sources: readonly Source[], from?: string | Conversion | null, options?: Options): Pandoc[] {
    if (!Array.isArray(sources)) throw new TypeError("readMany takes a list of texts (read reads one)");
    const conversion = from instanceof Conversion;
    const opts: Given = { ...(conversion ? readOptions(from) : {}), ...given(options) };
    refuse(opts, (k) => !READ_MANY.has(k), "readMany", "it takes only the options that affect reading");
    if (from && !conversion) opts.from = from;
    const format = opts.from ?? "markdown";
    const reader = engineOf(format, "read");
    checkPandadown(opts);
    return sources.map((source, i) => {
      try {
        const input = textOf(source);
        return reader === "json" ? parseInput(input) : decode(this.#pandadown.read(lines(input, opts), format, reading(opts)));
      } catch (e) {
        if (e instanceof PandocError) throw new PandocError(e.kind, `reading input ${i}: ${e.message}`, { cause: e });
        throw e;
      }
    });
  }

  /** `Libpandoc.write`, synchronous. */
  write(doc: Pandoc, to?: string | null, options?: Options): string | Uint8Array {
    const opts = given(options);
    refuse(opts, (k) => ["from", "input-files", "input-file"].includes(k), "write", "its input is the document");
    if (to) opts.to = to;
    return this.convert(serialize(doc), { ...opts, from: "json" });
  }
}

/** The library: `load` gives one. Every method is asynchronous, and `sync`
 *  has the same ones synchronous. */
export class Libpandoc {
  /** The same methods, synchronous. */
  readonly sync: Sync;

  constructor(sync: Sync) {
    this.sync = sync;
  }

  /** Convert `source` as `pandoc` would with these options: a string for a
   *  text format, bytes for the others (docx, epub, ...). By default from
   *  markdown, to html. */
  async convert(source: Source, options?: Options): Promise<string | Uint8Array> {
    return this.sync.convert(source, options);
  }

  /** Read `source` into a document (panir's `Pandoc`). `from` is a format
   *  (by default the options', else markdown), or, in a filter, the
   *  conversion the filter runs in: `source` is then read as that conversion
   *  reads its input. The other options are as `convert`'s, but not the
   *  output's. */
  async read(source: Source, from?: string | Conversion | null, options?: Options): Promise<Pandoc> {
    return this.sync.read(source, from, options);
  }

  /** Read many texts, each on its own: for a filter that reads many
   *  fragments, one call in place of many. `from` is as `read`'s; of the
   *  options, those that affect reading. Fails as the first text that can't
   *  be read. */
  async readMany(sources: readonly Source[], from?: string | Conversion | null, options?: Options): Promise<Pandoc[]> {
    return this.sync.readMany(sources, from, options);
  }

  /** Write a document as `convert` would from pandoc's JSON. `to` is the
   *  format (by default the options', else html). The other options are as
   *  `convert`'s, but not the input's. */
  async write(doc: Pandoc, to?: string | null, options?: Options): Promise<string | Uint8Array> {
    return this.sync.write(doc, to, options);
  }
}

const reading = (options: Given) => ({
  columns: options["columns"] as number | undefined,
  tabStop: options["preserve-tabs"] ? 0 : (options["tab-stop"] as number | undefined) ?? 4,
});

const writing = (options: Given) => ({
  columns: options["columns"] as number | undefined,
  wrap: options["wrap"] as string | undefined,
});

/** An output with a newline at its end, as pandoc gives each fragment. */
const ended = (text: string) => (text.endsWith("\n") ? text : text + "\n");

/** A document from an engine's JSON. */
const decode = (json: string) => fromJSON(JSON.parse(json));

/** A document from the caller's JSON. */
function parseInput(json: string): Pandoc {
  try {
    return parse(json);
  } catch (e) {
    throw new PandocError("PandocParseError", `JSON parse error: ${messageOf(e)}`, { cause: e });
  }
}

/** A text with its last line ended, as pandoc ends it when it expands the
 *  tabs. (A conversion adds a newline more: a code block left open at the
 *  end shows them.) */
const lines = (text: string, options: Given) => (text && reading(options).tabStop ? ended(text) : text);

/** The text of a source, prepared as pandoc does: a byte order mark and
 *  carriage returns left out; Latin-1 when its bytes aren't UTF-8. */
function textOf(source: Source): string {
  let text: string;
  if (typeof source === "string") text = source;
  else if (source instanceof Uint8Array) {
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(source);
    } catch {
      text = Array.from(source, (b) => String.fromCharCode(b)).join("");
    }
  } else throw new TypeError(`the source is text, a string or bytes, not ${source === null ? "null" : typeof source}`);
  return text.replace(/^\uFEFF/, "").replaceAll("\r", "");
}
