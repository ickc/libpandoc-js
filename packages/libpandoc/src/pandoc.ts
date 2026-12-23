// pandoc's engine: an instance of libpandoc.wasm, loaded when it is first
// needed, with pandadown's formats registered in it.

import { messageOf, PandocError, StoppedError } from "./errors.ts";
import { compile } from "./module.ts";
import type { ModuleSource } from "./module.ts";
import { FORMATS } from "./pandadown.ts";
import type { Pandadown } from "./pandadown.ts";

/** A result of libpandoc's C functions: status, output, the error's kind and
 *  message, the log. */
export type Result = [status: number, output: Uint8Array, kind: string | null, message: string | null, log: string];

/** libpandoc's C functions, on bytes. */
export interface Abi {
  abiVersion(): number;
  convert(options: string, input: Uint8Array): Result;
  readMany(request: string): Result;
  query(query: string): Result;
}

/** A filter as libpandoc's host takes it, on bytes: pandoc's JSON and the context. */
export type HostFilter = (doc: Uint8Array, context: Uint8Array) => Uint8Array;

/** An instance of libpandoc.wasm (host/core.mjs). */
export interface Host {
  abi: Abi & { convertFilters(options: string, input: string | Uint8Array | null, filters: HostFilter[]): Result };
  registerFormat(name: string, f: (input: string, context: never) => string): void;
  close(): void;
}

/** A warning of pandoc's: a citation or an image that isn't found, ... */
export interface Warning {
  /** What it says, its type before it: "[CouldNotFetchResource] Could not fetch resource a.png: ...". */
  message: string;
  /** pandoc's name for it. */
  type: string;
  /** pandoc's other fields: "pretty" (the message alone), "path", "line", ... */
  [field: string]: unknown;
}

/** Text of pandoc's with "-", as its command has it, for the files it keeps
 *  the input and the output of a call in. */
export const withoutTemporary = (text: string) => text.replace(/\/tmp\/libpandoc-\w+\/(stdin|stdout\.out)\b/g, "-");

/** The files pandoc sees: none by default. */
export interface Files {
  /** In Node: directories of the disk by the path pandoc sees them at,
   *  `{ "/work": "." }`. pandoc may read and write in them (on Windows, read). */
  preopens?: Record<string, string> | undefined;
  /** In a page: files in memory, in pandoc's /tmp, `{ "/tmp/a.bib": text }`. */
  files?: Record<string, string | Uint8Array> | undefined;
}

export class Pandoc {
  readonly #source: ModuleSource;
  readonly #files: Files;
  readonly #pandadown: Pandadown;
  readonly #onWarning: (warning: Warning) => void;
  #module: WebAssembly.Module | undefined;
  #host: Host | undefined;
  #loading: Promise<void> | undefined;
  #closed = false;

  constructor(source: ModuleSource, files: Files, pandadown: Pandadown, onWarning: (warning: Warning) => void) {
    this.#source = source;
    this.#files = files;
    this.#pandadown = pandadown;
    this.#onWarning = onWarning;
  }

  get loaded(): boolean {
    return this.#host !== undefined;
  }

  /** Load it, unless it is: once, whoever waits for it. After a failure the
   *  next call tries again. */
  async load(): Promise<void> {
    if (this.#closed) throw new Error("pandoc was closed: load the library again");
    if (this.#host) return;
    await (this.#loading ??= this.#start().finally(() => { this.#loading = undefined; }));
  }

  async #start() {
    this.#module ??= await compile(this.#source);
    const host = globalThis.process?.platform === "win32"
      ? await loadOnWindows(this.#module, this.#files.preopens)
      : await (await import("#host")).load(this.#module, this.#files);
    for (const name of FORMATS)
      host.registerFormat(name, (input, context) => this.#pandadown.answer(input, context));
    if (this.#closed) {
      host.close();
      throw new Error("pandoc was closed while it was loading");
    }
    this.#host = host;
  }

  /** Call the instance. One that stops is dropped, and `load` makes another. */
  use(f: (abi: Host["abi"]) => Result): Result {
    const host = this.#host;
    if (!host) throw new Error("pandoc isn't loaded: a synchronous method needs `await lib.loadPandoc()` before it");
    try {
      return f(host.abi);
    } catch (e) {
      if ((e as Error).name !== "StoppedError") throw e;
      host.close();
      if (this.#host === host) this.#host = undefined;
      throw e instanceof StoppedError ? e : new StoppedError(messageOf(e), { cause: e });
    }
  }

  /** The output of a call, or its error; its warnings told first. */
  output(f: (abi: Host["abi"]) => Result): Uint8Array {
    const [status, output, kind, message, log] = this.use(f);
    for (const entry of JSON.parse(withoutTemporary(log)) as { type: string; verbosity?: string; pretty?: string }[])
      if ((entry.verbosity ?? "WARNING") === "WARNING")
        this.#onWarning({ ...entry, message: `[${entry.type}] ${entry.pretty ?? JSON.stringify(entry)}` });
    if (status !== 0) throw new PandocError(kind ?? "Exception", message ?? "");
    return output;
  }

  close(): void {
    this.#closed = true;
    this.#host?.close();
    this.#host = undefined;
    this.#module = undefined;
  }
}

/** An instance in Node on Windows, whose node:wasi can't list a folder, so
 *  that pandoc can't remove its temporary one: with a page's host, its /tmp
 *  in memory. */
async function loadOnWindows(module: WebAssembly.Module, preopens: Record<string, string> = {}): Promise<Host> {
  const [{ load }, { nodeDirectory }] = await Promise.all([import("#page-host"), import("#node-dir")]);
  return load(module, { preopens: Object.entries(preopens).map(([name, path]) => nodeDirectory(path, name)) });
}
