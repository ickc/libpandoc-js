// The filters of this process: panir's filter objects and functions.

import { applyFilter, Conversion } from "panir";
import type { AnyFilter, Pandoc } from "panir";

import type { FilterContext } from "./conversion.ts";
import type { Sync } from "./library.ts";
import type { Given } from "./options.ts";

/** A filter that is a function: it changes the document or returns one. It
 *  is told the conversion it runs in, and given the library's synchronous
 *  methods (`lib.sync`), as filters are synchronous: pandoc calls them from
 *  inside a run. */
export type FilterFunction = (doc: Pandoc, conversion: Conversion, sync: Sync) => Pandoc | void | null | undefined;

/** One of pandoc's own filters, which need pandoc: a Lua filter's path,
 *  "citeproc", "panclude", or an entry as in a defaults file. */
export type PandocFilter = string | { type: string; path?: string; [key: string]: unknown };

/** What `filters` lists: panir's filter objects, functions, pandoc's own. */
export type Filter = AnyFilter | FilterFunction | PandocFilter;

/** A filter of this process, and its place in the list given. */
export interface Member {
  index: number;
  filter: AnyFilter | FilterFunction;
}

/** The filters of this process, each with its place. */
export function members(filters: readonly unknown[]): Member[] {
  return filters.map((filter, index) => {
    if (typeof filter !== "function" && (typeof filter !== "object" || filter === null || Array.isArray(filter)))
      throw new TypeError(`filters[${index}]: a filter object, a function or one of pandoc's own, `
        + `not ${Array.isArray(filter) ? "a list" : String(filter)}`);
    return { index, filter: filter as Member["filter"] };
  });
}

/** The document after these filters, one after the other on the same
 *  object. What one throws comes out as it is. */
export function run(filters: Member[], doc: Pandoc, context: FilterContext, options: Given, sync: Sync): Pandoc {
  const { filters: _, ...told } = options;
  for (const { index, filter } of filters) {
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
