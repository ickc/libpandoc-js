// The filters of this process: panir's filter objects, functions, wasm filters.

import { applyFilter, Conversion, parse, serialize } from "panir";
import type { Filter as FilterObject, Pandoc } from "panir";

import type { FilterContext } from "./conversion.ts";
import { messageOf } from "./errors.ts";
import type { Sync } from "./library.ts";
import { bytesOf } from "./module.ts";
import type { ModuleSource } from "./module.ts";
import type { Given } from "./options.ts";
import type { Abi } from "./pandoc.ts";

/** A filter that is a function: it changes the document or returns one. It
 *  is told the conversion it runs in, and given the library's synchronous
 *  methods (`lib.sync`), as filters are synchronous: pandoc calls them from
 *  inside a run. */
export type FilterFunction = (doc: Pandoc, conversion: Conversion, sync: Sync) => Pandoc | void | null | undefined;

/** One of pandoc's own filters, which need pandoc: a Lua filter's path,
 *  "citeproc", "panclude", or an entry as in a defaults file. */
export type PandocFilter = string | { type: string; path?: string; roots?: readonly string[] };

/** The pandoc a wasm filter calls, in the shape of libpandoc's hosts. */
export interface Guest {
  abi: Abi;
  query(query: object): unknown;
}

/** A filter compiled to WebAssembly (`wasmFilter`). */
export interface WasmFilter {
  readonly bytes: true;
}

/** What it is to libpandoc's hosts. (Not in its type, or TypeScript would not
 *  know which function one written in place among `filters` is.) */
type RunWasm = (doc: Uint8Array, context: Uint8Array, pandoc: Guest) => Uint8Array;

/** What `filters` lists: panir's filter objects, functions, wasm filters,
 *  pandoc's own. */
export type Filter = FilterObject | FilterFunction | WasmFilter | PandocFilter;

/** What a wasm filter is given: nothing but the document, by default. */
export interface WasmFilterOptions {
  /** Its name, in messages and as its first argument. */
  name?: string;
  /** Environment variables: names and values, or in Node names alone, their
   *  values this process's. By default, in Node, those $LIBPANDOC_WASM_ENV names. */
  env?: Record<string, string> | readonly string[];
  /** The most memory it may have, in bytes. By default, in Node, $LIBPANDOC_WASM_MAX_MEMORY. */
  maxMemory?: number | null;
  /** Directories it sees, as preopens of @bjorn3/browser_wasi_shim. By
   *  default, in Node, those of $LIBPANDOC_WASM_DIRS, to read. */
  preopens?: readonly unknown[];
  /** Where the lines of its standard error go: by default to the console. */
  stderr?: (line: string) => void;
}

/** A filter from a WebAssembly module: a pandoc JSON filter built for WASI
 *  (`wasm32-wasip1`). For a filter one doesn't trust: it sees the document
 *  and what `options` give it. What it asks of pandoc goes to `lib.sync`,
 *  without files. */
export async function wasmFilter(source: ModuleSource, options: WasmFilterOptions = {}): Promise<WasmFilter> {
  const { wasmFilter: make } = await import("#wasm-filter");
  return make(await bytesOf(source), options);
}

/** A filter of this process, and its place in the list given. */
export interface Member {
  index: number;
  filter: FilterObject | FilterFunction | WasmFilter;
}

/** Whether a filter is one of pandoc's own. */
export const isPandocs = (filter: unknown): filter is PandocFilter => typeof filter === "string"
  || (typeof filter === "object" && filter !== null && typeof (filter as { type?: unknown }).type === "string");

/** A filter of this process, checked. */
export function member(filter: unknown, index: number): Member {
  if (typeof filter !== "function" && (typeof filter !== "object" || filter === null || Array.isArray(filter)))
    throw new TypeError(`filters[${index}]: a filter object, a function or one of pandoc's own, `
      + `not ${Array.isArray(filter) ? "a list" : String(filter)}`);
  return { index, filter: filter as Member["filter"] };
}

/** The document after these filters, one after the other on the same
 *  object. What one throws comes out as it is. */
export function run(filters: Member[], doc: Pandoc, context: FilterContext, options: Given, sync: Sync, guest: Guest): Pandoc {
  const { filters: _, ...told } = options;
  for (const { index, filter } of filters) {
    if ("bytes" in filter) {
      const utf8 = new TextEncoder();
      const out = (filter as unknown as RunWasm)(utf8.encode(serialize(doc)), utf8.encode(JSON.stringify(context)), guest);
      try {
        doc = parse(new TextDecoder().decode(out));
      } catch (e) {
        throw new Error(`filters[${index}] wrote what is not a document: ${messageOf(e)}`, { cause: e });
      }
      continue;
    }
    // (one for each: what a filter does to it doesn't reach the next)
    const conversion = Conversion.fromContext(structuredClone(context), { ...told });
    if (typeof filter !== "function") {
      doc = applyFilter(doc, filter, conversion);
      continue;
    }
    const out: unknown = filter(doc, conversion, sync) ?? doc;
    if (typeof (out as PromiseLike<unknown>).then === "function") {
      Promise.resolve(out).catch(() => {}); // (its failure, if any, is this one)
      throw new TypeError(`filters[${index}] returned a promise: a filter is synchronous, as pandoc calls it from `
        + "inside a run (its third argument has the library's synchronous methods)");
    }
    if (typeof out !== "object" || !Array.isArray((out as Pandoc).blocks))
      throw new TypeError(`filters[${index}] returned ${typeof out === "object" ? "an object that is" : typeof out + ","} `
        + "not a document");
    doc = out as Pandoc;
  }
  return doc;
}
