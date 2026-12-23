// The interface: the methods asynchronous, and the same ones synchronous.

import type { Conversion, Pandoc } from "panir";

import type { Call, Engines } from "./engines.ts";
import type { Options } from "./options.ts";
import type { Named, Output, Writing } from "./output.ts";

/** A text: a string, or its bytes in UTF-8. (Or the bytes of a docx, an epub, ...) */
export type Source = string | Uint8Array;

/** The library's methods, synchronous: `lib.sync`, and a filter's third
 *  argument. One that needs pandoc throws unless it is loaded
 *  (`await lib.loadPandoc()`). */
export class Sync {
  readonly #engines: Engines;

  constructor(engines: Engines) {
    this.#engines = engines;
  }

  /** `Libpandoc.convert`, synchronous. */
  convert<const T extends Named = undefined>(
    source: Source | null, options?: Writing<T>): Output<T> {
    return this.#engines.convert(source, options).run() as Output<T>;
  }

  /** `Libpandoc.read`, synchronous. */
  read(source: Source | null, from?: string | Conversion | null, options?: Options): Pandoc {
    return this.#engines.read(source, from, options).run();
  }

  /** `Libpandoc.readMany`, synchronous. */
  readMany(sources: readonly Source[], from?: string | Conversion | null, options?: Options): Pandoc[] {
    return this.#engines.readMany(sources, from, options).run();
  }

  /** `Libpandoc.write`, synchronous. */
  write<const F extends Named = undefined, const T extends Named = undefined>(
    doc: Pandoc, to?: F, options?: Writing<T>): Output<F, T> {
    return this.#engines.write(doc, to, options).run() as Output<F, T>;
  }

  /** `Libpandoc.query`, synchronous. */
  query(name: string, params?: Record<string, unknown>): unknown {
    return this.#engines.query(name, params).run();
  }
}

/** The library: `load` gives one. Every method is asynchronous, as it loads
 *  pandoc when it needs it, and `sync` has the same ones synchronous. */
export class Libpandoc {
  readonly #engines: Engines;
  /** The same methods, synchronous. */
  readonly sync: Sync;

  constructor(engines: Engines) {
    this.#engines = engines;
    this.sync = engines.sync = new Sync(engines);
  }

  /** Convert `source` as `pandoc` would with these options: a string for a
   *  text format, bytes for the others (docx, epub, ...). By default from
   *  markdown, to html. `null` for the options' "input-files". */
  async convert<const T extends Named = undefined>(
    source: Source | null, options?: Writing<T>): Promise<Output<T>> {
    return await this.#run(this.#engines.convert(source, options)) as Output<T>;
  }

  /** Read `source` into a document (panir's `Pandoc`). `from` is a format
   *  (by default the options', else markdown), or, in a filter, the
   *  conversion the filter runs in: `source` is then read as that conversion
   *  reads its input. The other options are as `convert`'s, but not the
   *  output's. */
  async read(source: Source | null, from?: string | Conversion | null, options?: Options): Promise<Pandoc> {
    return this.#run(this.#engines.read(source, from, options));
  }

  /** Read many texts, each on its own: for a filter that reads many
   *  fragments, one call in place of many. `from` is as `read`'s; of the
   *  options, those that affect reading. Fails as the first text that can't
   *  be read. */
  async readMany(sources: readonly Source[], from?: string | Conversion | null, options?: Options): Promise<Pandoc[]> {
    return this.#run(this.#engines.readMany(sources, from, options));
  }

  /** Write a document as `convert` would from pandoc's JSON. `to` is the
   *  format (by default the options', else html). The other options are as
   *  `convert`'s, but not the input's. */
  async write<const F extends Named = undefined, const T extends Named = undefined>(
    doc: Pandoc, to?: F, options?: Writing<T>): Promise<Output<F, T>> {
    return await this.#run(this.#engines.write(doc, to, options)) as Output<F, T>;
  }

  /** Ask pandoc: "version", "input-formats", "output-formats", ...
   *  (libpandoc.h, `pandoc_query`), with the query's other fields. */
  async query(name: string, params?: Record<string, unknown>): Promise<unknown> {
    return this.#run(this.#engines.query(name, params));
  }

  /** Load pandoc now, for `sync` or for a filter that needs it. */
  async loadPandoc(): Promise<void> {
    await this.#engines.pandoc.load();
  }

  /** Free pandoc's instance: its memory, in Node its temporary folder. A
   *  call that needs pandoc fails after it. */
  close(): void {
    this.#engines.close();
  }

  [Symbol.dispose](): void {
    this.close();
  }

  async #run<T>(call: Call<T>): Promise<T> {
    // (again if another call, waiting for the same instance, stopped it)
    while (call.pandoc && !this.#engines.pandoc.loaded) await this.loadPandoc();
    return call.run();
  }
}
