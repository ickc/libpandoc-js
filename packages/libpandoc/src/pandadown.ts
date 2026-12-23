// pandadown's engine: its command, built for wasm32-wasip1, run with a small
// WASI of its own (standard input and output in memory, no files). A new
// instance for each run, about 0.2 ms: nothing is left of one for the next.

import { formatError, messageOf } from "./errors.ts";

const EBADF = 8;
const ENOTCAPABLE = 76;
/** pandoc's default, which the columns of both engines are when not given. */
const COLUMNS = 72;

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder("utf-8", { ignoreBOM: true });

class Exit extends Error {
  readonly code: number;

  constructor(code: number) {
    super(`exit ${code}`);
    this.code = code;
  }
}

/** How a text is read, by pandoc's names. */
export interface Reading {
  columns?: number | undefined;
  /** 0: tabs are kept. */
  tabStop: number;
}

/** How a document is written, by pandoc's names. */
export interface Writing {
  columns?: number | undefined;
  wrap?: string | undefined;
}

/** What pandoc tells the function of a registered format (libpandoc.h's
 *  `pandoc_register_format`), as far as pandadown needs it. */
interface FormatContext {
  call: "read" | "write";
  format: string;
  sources?: { name: string; line: number }[];
  citeproc?: boolean;
  "reader-options"?: { columns: number };
  "writer-options"?: { columns: number; "wrap-text": string; template: true | null };
}

/** The formats of pandadown's, by the names pandoc is given. */
export const FORMATS = ["pfm", "pandadown:pfm", "pandadown:commonmark", "pandadown:commonmark_x", "pandadown:gfm",
  "pandadown:html"];

/** Why pandadown's HTML isn't a page. */
export const FRAGMENT = "pandadown:html is a fragment: html writes a whole page";

/** A format as pandadown's command takes it: without the engine's name, in
 *  small letters (as pandoc takes a format's name). */
const bare = (format: string) => format.toLowerCase().replace(/^pandadown:/, "");

/** Whether a document, as pandoc's JSON, has metadata. */
function hasMeta(json: string): boolean {
  // (as both engines write one without any: most documents aren't parsed)
  if (/^\{"pandoc-api-version":\[[\d,]+\],"meta":\{\}/.test(json)) return false;
  return Object.keys((JSON.parse(json) as { meta: object }).meta).length > 0;
}

export class Pandadown {
  readonly #module: WebAssembly.Module;

  constructor(module: WebAssembly.Module) {
    this.#module = module;
  }

  /** A text to pandoc's JSON. */
  read(text: string, format: string, how: Reading): string {
    return this.#convert(format, text, ["-f", bare(format), "-t", "json", ...reading(how)]);
  }

  /** pandoc's JSON to a text, a fragment: without the metadata, which pandoc
   *  writes only in a standalone document. */
  write(json: string, format: string, how: Writing): string {
    const input = hasMeta(json) ? JSON.stringify({ ...(JSON.parse(json) as object), meta: {} }) : json;
    return this.#convert(format, input, ["-f", "json", "-t", bare(format), ...writing(how)]);
  }

  /** A text to HTML, a fragment: `read` and `write` in one run, in a third
   *  of the time. */
  html(text: string, format: string, how: Reading): string {
    return this.#convert(format, text, ["-f", bare(format), "-t", "html", ...reading(how)]);
  }

  /** What pandoc asks of a registered format: to read a text or to write a
   *  document (`input`), as `context` says. */
  answer(input: string, context: FormatContext): string {
    const { call, format } = context;
    if (call === "read") {
      if (context.sources?.some((s) => s.name !== "-") && /\+rebase_relative_paths/i.test(format))
        throw new Error("rebase_relative_paths needs the files' names, which pandadown can't be told here");
      // (pandoc expanded the tabs, or was told to keep them)
      return this.#run(input, ["-f", bare(format), "-t", "json",
        ...reading({ tabStop: 0, columns: context["reader-options"]?.columns })]);
    }
    const options = context["writer-options"];
    if (bare(format) === "html") {
      // (a document has its metadata only when the output is standalone)
      if (options?.template || hasMeta(input)) throw new Error(FRAGMENT);
      return this.#run(input, ["-f", "json", "-t", "html"]);
    }
    // citations rendered are written as their text (only pfm has others)
    const to = bare(format) + (context.citeproc && bare(format).startsWith("pfm") ? "-citations" : "");
    return this.#run(input, ["-f", "json", "-t", to,
      ...writing({ wrap: options?.["wrap-text"].replace(/^wrap-/, ""), columns: options?.columns })]);
  }

  /** `#run`, failing as pandoc says that a registered format failed. */
  #convert(format: string, input: string, args: string[]): string {
    try {
      return this.#run(input, args);
    } catch (e) {
      throw formatError(format, messageOf(e), { cause: e });
    }
  }

  /** Run the command: its standard output; an error with its message when it fails. */
  #run(input: string, args: string[]): string {
    const { imports, output, error, attach } = wasi(["pandadown", ...args], utf8.encode(input));
    const instance = new WebAssembly.Instance(this.#module, { wasi_snapshot_preview1: imports });
    const { memory, _start } = instance.exports as { memory: WebAssembly.Memory; _start(): void };
    attach(memory);
    try {
      _start();
    } catch (e) {
      const said = error().trim().replace(/^pandadown: /, "");
      if (!(e instanceof Exit)) throw new Error(`pandadown stopped: ${said || messageOf(e)}`, { cause: e });
      if (e.code !== 0) throw new Error(said || `pandadown exited with status ${e.code}`);
    }
    return output();
  }
}

/** A number of columns, pandoc's default for one below 0. */
const columnsOf = (n: number | undefined) => ["--columns", String(n === undefined || n < 0 ? COLUMNS : n)];
const reading = (how: Reading) => ["--tab-stop", String(how.tabStop), ...columnsOf(how.columns)];
const writing = (how: Writing) => ["--wrap", how.wrap ?? "auto", ...columnsOf(how.columns)];

/** The WASI of one run: `argv` and `input` in, standard output and error out,
 *  nothing else. */
function wasi(argv: string[], input: Uint8Array) {
  const args = argv.map((a) => utf8.encode(a + "\0"));
  const out: Uint8Array[] = [];
  const err: Uint8Array[] = [];
  let at = 0; // in the input
  let memory: WebAssembly.Memory;
  const view = () => new DataView(memory.buffer);
  const bytes = () => new Uint8Array(memory.buffer);
  const badFile = () => EBADF;

  /** `f(pointer, length)` for each buffer of a vector, until it says to stop;
   *  the number of bytes it took is put at `total`. */
  function vector(iovs: number, n: number, total: number, f: (p: number, length: number) => number) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const length = view().getUint32(iovs + 8 * i + 4, true);
      const took = f(view().getUint32(iovs + 8 * i, true), length);
      sum += took;
      if (took < length) break;
    }
    view().setUint32(total, sum, true);
    return 0;
  }

  const imports = {
    args_sizes_get(count: number, size: number) {
      view().setUint32(count, args.length, true);
      view().setUint32(size, args.reduce((n, a) => n + a.length, 0), true);
      return 0;
    },
    args_get(pointers: number, buffer: number) {
      args.forEach((a, i) => {
        view().setUint32(pointers + 4 * i, buffer, true);
        bytes().set(a, buffer);
        buffer += a.length;
      });
      return 0;
    },
    environ_sizes_get(count: number, size: number) {
      view().setUint32(count, 0, true);
      view().setUint32(size, 0, true);
      return 0;
    },
    environ_get: () => 0,
    random_get(p: number, length: number) {
      crypto.getRandomValues(bytes().subarray(p, p + length));
      return 0;
    },
    clock_time_get(id: number, _precision: bigint, time: number) {
      const ms = id === 0 ? Date.now() : performance.now();
      view().setBigUint64(time, BigInt(Math.round(ms * 1e6)), true);
      return 0;
    },
    fd_fdstat_get(fd: number, stat: number) {
      if (fd > 2) return EBADF;
      view().setUint8(stat, 2); // a character device
      view().setUint16(stat + 2, 0, true);
      view().setBigUint64(stat + 8, 0xffffffffn, true);
      view().setBigUint64(stat + 16, 0xffffffffn, true);
      return 0;
    },
    fd_filestat_get: badFile,
    fd_prestat_get: badFile,
    fd_prestat_dir_name: badFile,
    fd_close: () => 0,
    path_open: () => ENOTCAPABLE,
    fd_read(fd: number, iovs: number, n: number, total: number) {
      if (fd !== 0) return EBADF;
      return vector(iovs, n, total, (p, length) => {
        const chunk = input.subarray(at, at + length);
        bytes().set(chunk, p);
        at += chunk.length;
        return chunk.length;
      });
    },
    fd_write(fd: number, iovs: number, n: number, total: number) {
      if (fd !== 1 && fd !== 2) return EBADF;
      return vector(iovs, n, total, (p, length) => {
        (fd === 1 ? out : err).push(bytes().slice(p, p + length));
        return length;
      });
    },
    proc_exit(code: number) {
      throw new Exit(code);
    },
  };
  return { imports, output: () => text(out), error: () => text(err), attach: (m: WebAssembly.Memory) => { memory = m; } };
}

/** The text of its pieces, which may be cut anywhere. */
function text(chunks: Uint8Array[]): string {
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return fromUtf8.decode(all);
}
