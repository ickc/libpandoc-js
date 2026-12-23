// What each method does, and by which engine. A call is first prepared: its
// options checked and its engine chosen, from the names and the options
// alone, never from whether pandoc is loaded already. Then it runs, once
// pandoc is there if the call needs it.

import { Conversion, fromJSON, parse, serialize } from "panir";
import type { Pandoc as Document } from "panir";

import { contextOf, PANDOC_VERSION, READ_MANY, readOptions } from "./conversion.ts";
import { messageOf, PandocError, StoppedError } from "./errors.ts";
import { isPandocs, member, run } from "./filters.ts";
import type { Guest, Member } from "./filters.ts";
import type { Source, Sync } from "./library.ts";
import { beyondPandadown, checkFragment, engineOf, given, isBinary, needsPandoc, refuse } from "./options.ts";
import type { Given, Options } from "./options.ts";
import { withoutTemporary } from "./pandoc.ts";
import type { HostFilter, Pandoc, Result } from "./pandoc.ts";
import type { Pandadown } from "./pandadown.ts";

/** A call, prepared: whether it needs pandoc, and what does it. */
export interface Call<T> {
  pandoc: boolean;
  run(): T;
}

/** What `pandoc_read_many` gives for a text: its document, or why not. */
type Read = { error?: { kind: string; message: string } };

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();

export class Engines {
  readonly #pandadown: Pandadown;
  readonly #pandoc: Pandoc | undefined;
  /** What filters are given. */
  sync!: Sync;

  constructor(pandadown: Pandadown, pandoc: Pandoc | undefined) {
    this.#pandadown = pandadown;
    this.#pandoc = pandoc;
  }

  /** pandoc, or an error when it wasn't given. */
  get pandoc(): Pandoc {
    if (!this.#pandoc) throw needsPandoc("only pandoc does this");
    return this.#pandoc;
  }

  close(): void {
    this.#pandoc?.close();
  }

  convert(source: Source | null, options: Options | undefined): Call<string | Uint8Array> {
    const opts = given(options);
    checkFragment(opts);
    const { from = "markdown", to = "html" } = opts;
    if (this.#needsPandoc(opts, engineOf(from, "read", !!this.#pandoc), engineOf(to, "write", !!this.#pandoc)))
      return { pandoc: true, run: () => this.#byPandoc(source, opts) };
    return { pandoc: false, run: () => this.#byPandadown(textOf(source), from, to, opts) };
  }

  read(source: Source | null, from: string | Conversion | null | undefined, options: Options | undefined): Call<Document> {
    if (from instanceof Conversion) {
      const many = this.readMany([source as Source], from, options);
      return { pandoc: many.pandoc, run: () => many.run()[0]! };
    }
    const opts = given(options);
    refuse(opts, (k) => k === "to" || k === "output-file", "read", "it gives the document");
    const call = this.convert(source, { ...opts, ...(from && { from }), to: "json" });
    return { pandoc: call.pandoc, run: () => decode(call.run() as string) };
  }

  readMany(sources: readonly Source[], from: string | Conversion | null | undefined, options: Options | undefined): Call<Document[]> {
    if (!Array.isArray(sources)) throw new TypeError("readMany takes a list of texts (read reads one)");
    const conversion = from instanceof Conversion;
    const opts: Given = { ...(conversion ? readOptions(from) : {}), ...given(options) };
    refuse(opts, (k) => !READ_MANY.has(k), "readMany", "it takes only the options that affect reading");
    if (from && !conversion) opts.from = from;
    const { from: format = "markdown" } = opts;
    const pandoc = this.#needsPandoc(opts, engineOf(format, "read", !!this.#pandoc));
    const texts = sources.map(textOf);
    const failed = (i: number, kind: string, message: string) => new PandocError(kind, `reading input ${i}: ${message}`);
    const run = pandoc
      ? () => (JSON.parse(fromUtf8.decode(this.pandoc.output((abi) =>
        abi.readMany(JSON.stringify({ options: { ...opts, from: format }, inputs: texts }))))) as Read[]).map((doc, i) => {
        if (doc.error) throw failed(i, doc.error.kind, doc.error.message);
        return fromJSON(doc);
      })
      : () => texts.map((text, i) => {
        try {
          return decode(this.#read(text, format, opts));
        } catch (e) {
          throw e instanceof PandocError ? failed(i, e.kind, e.message) : e;
        }
      });
    return { pandoc, run };
  }

  write(doc: Document, to: string | null | undefined, options: Options | undefined): Call<string | Uint8Array> {
    const opts = given(options);
    refuse(opts, (k) => ["from", "input-files", "input-file"].includes(k), "write", "its input is the document");
    return this.convert(serialize(doc), { ...opts, ...(to && { to }), from: "json" });
  }

  query(name: string, params: Record<string, unknown> | undefined): Call<unknown> {
    const { pandoc } = this;
    return { pandoc: true, run: () => JSON.parse(fromUtf8.decode(pandoc.output((abi) => abi.query(JSON.stringify({ ...params, query: name }))))) };
  }

  /** Whether a call is pandoc's to do; an error if it is, without pandoc. */
  #needsPandoc(options: Given, ...engines: string[]): boolean {
    if (engines.includes("pandoc")) return true;
    const beyond = beyondPandadown(options);
    if (beyond && !this.#pandoc) throw needsPandoc(beyond);
    return beyond !== undefined;
  }

  // pandadown's

  /** One text to pandoc's JSON, as `readMany` reads it. */
  #read(text: string, from: string, options: Given): string {
    if (from.toLowerCase() === "json") return serialize(parseInput(text));
    return this.#pandadown.read(lines(text, options), from, reading(options));
  }

  #byPandadown(text: string, from: string, to: string, options: Given): string {
    const isJson = (format: string) => format.toLowerCase() === "json";
    const filters = ((options["filters"] ?? []) as unknown[]).map(member);
    // (pandoc adds a newline to a conversion's input)
    const input = isJson(from) ? text : lines(text, options) + "\n";
    if (!filters.length && !isJson(from) && /^(pandadown:)?html$/i.test(to))
      return ended(this.#pandadown.html(input, from, reading(options)));

    let json = this.#read(input, from, options);
    if (filters.length)
      json = serialize(run(filters, decode(json), contextOf(options, from, to), options, this.sync, this.#guest));
    return ended(isJson(to) ? json : this.#pandadown.write(json, to, writing(options)));
  }

  // pandoc's

  #byPandoc(source: Source | null, options: Given): string | Uint8Array {
    if (typeof source !== "string" && !(source instanceof Uint8Array) && !options["input-files"] && !options["input-file"])
      textOf(source); // (its error)
    // each run of consecutive filters of this process is one of pandoc's
    // filters, so that the document goes out and back once
    const entries: unknown[] = [];
    const runs: Member[][] = [];
    let last: Member[] | undefined;
    ((options["filters"] ?? []) as unknown[]).forEach((filter, i) => {
      if (isPandocs(filter)) {
        if ((filter as { type?: string }).type === "callback")
          throw new TypeError(`filters[${i}]: a function is given as it is, not as a "callback"`);
        entries.push(filter);
        last = undefined;
        return;
      }
      if (!last) {
        entries.push({ type: "callback", index: runs.length });
        runs.push(last = []);
      }
      last.push(member(filter, i));
    });
    let thrown: { error: unknown } | undefined;
    const callbacks = runs.map((filters): HostFilter => (doc, context) => {
      try {
        const told = withoutTemporary(fromUtf8.decode(context));
        const out = run(filters, decode(fromUtf8.decode(doc)), JSON.parse(told), options, this.sync, this.#guest);
        return utf8.encode(serialize(out));
      } catch (error) {
        thrown = { error };
        throw error;
      }
    });
    let out;
    try {
      out = this.pandoc.output((abi) => abi.convertFilters(JSON.stringify({ ...options, filters: entries }), source, callbacks));
    } catch (e) {
      // (pandoc says what the filter threw in its own words)
      throw thrown && !(e instanceof StoppedError) ? thrown.error : e;
    }
    if (isBinary(options.to ?? "html")) return out;
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(out);
    } catch (e) {
      throw new TypeError(`the output (${options.to}) isn't text`, { cause: e });
    }
  }

  // a wasm filter's

  /** What a wasm filter calls: this library's engines, by its names, without
   *  files. (`untrusted` tells libpandoc to refuse what would read, write or
   *  run something; pandadown does none of it.) */
  get #guest(): Guest {
    const version = JSON.stringify(PANDOC_VERSION);
    const options = (text: string) => {
      const { untrusted: _, ...rest } = JSON.parse(text) as Record<string, unknown>;
      return { ...rest, sandbox: true };
    };
    return {
      query: () => PANDOC_VERSION,
      abi: {
        abiVersion: () => 1020,
        convert: (text, input) => answer(() => {
          const call = this.convert(input, options(text));
          return call.pandoc ? this.pandoc.use((abi) => abi.convert(text, input)) : call.run();
        }),
        readMany: (text) => answer(() => {
          const request = JSON.parse(text) as { options: object; inputs: string[] };
          const opts = given(options(JSON.stringify(request.options)));
          const { from = "markdown" } = opts;
          if (this.#needsPandoc(opts, engineOf(from, "read", !!this.#pandoc)))
            return this.pandoc.use((abi) => abi.readMany(text));
          return `[${request.inputs.map((input) => {
            try {
              return this.#read(textOf(input), from, opts);
            } catch (e) {
              return JSON.stringify({ error: { kind: e instanceof PandocError ? e.kind : "Exception", message: messageOf(e) } });
            }
          }).join(",")}]`;
        }),
        query: (text) => answer(() => (JSON.parse(text) as { query?: string }).query === "version" ? version
          : this.pandoc.use((abi) => abi.query(text))),
      },
    };
  }
}

/** libpandoc's result of a call that gives one, or an output, or an error of pandoc's. */
function answer(f: () => Result | string | Uint8Array): Result {
  try {
    const out = f();
    return Array.isArray(out) ? out : [0, typeof out === "string" ? utf8.encode(out) : out as Uint8Array, null, null, "[]"];
  } catch (e) {
    if (!(e instanceof PandocError)) throw e; // (the host answers with it)
    return [1, new Uint8Array(), e.kind, e.message, "[]"];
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

/** A text with a newline at its end, as pandoc gives each fragment. */
const ended = (text: string) => (text.endsWith("\n") ? text : text + "\n");

/** A text with its last line ended, as pandoc ends it when it expands the tabs. */
const lines = (text: string, options: Given) => (text && reading(options).tabStop ? ended(text) : text);

/** A document from an engine's JSON. */
const decode = (json: string) => fromJSON(JSON.parse(json));

/** A document from the caller's JSON. */
function parseInput(json: string): Document {
  try {
    return parse(json);
  } catch (e) {
    throw new PandocError("PandocParseError", `JSON parse error: ${messageOf(e)}`, { cause: e });
  }
}

/** The text of a source, prepared as pandoc does: a byte order mark and
 *  carriage returns left out; Latin-1 when its bytes aren't UTF-8. */
function textOf(source: unknown): string {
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
