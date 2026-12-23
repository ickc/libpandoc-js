// The options, the formats' names, and what they ask of which engine.

import { isPandocs } from "./filters.ts";
import type { Filter } from "./filters.ts";
import { FORMATS, FRAGMENT } from "./pandadown.ts";
import { formatError, optionError, PandocError } from "./errors.ts";

/** Options, by the keys of pandoc's defaults files
 *  (https://pandoc.org/MANUAL.html#defaults-files), spelled as there. One
 *  that is `null` or `undefined` isn't there. Those named here pandadown has too. */
export interface Options {
  /** The input's format, with extensions: "pfm", "commonmark_x-smart". */
  from?: string | null | undefined;
  /** pandoc's other name for `from`. */
  reader?: string | null | undefined;
  /** The output's format. */
  to?: string | null | undefined;
  /** pandoc's other name for `to`. */
  writer?: string | null | undefined;
  /** How the lines of the output are broken: "auto" (to `columns`), "none" or "preserve". */
  wrap?: "auto" | "none" | "preserve" | null | undefined;
  /** The width of a line, 72 by default. */
  columns?: number | null | undefined;
  /** The spaces of a tab, 4 by default. */
  "tab-stop"?: number | null | undefined;
  /** Whether the input's tabs stay. */
  "preserve-tabs"?: boolean | null | undefined;
  /** What changes the document between reading and writing, in order. */
  filters?: readonly Filter[] | null | undefined;
  /** pandoc's sandbox: no file is read but those named in the options.
   *  (pandadown reads none.) */
  sandbox?: boolean | null | undefined;
  /** Seconds after which pandoc stops. The time pandadown takes, which grows
   *  with the text alone, isn't counted. */
  timeout?: number | null | undefined;
  /** pandoc's others. */
  [key: string]: unknown;
}

/** pandoc's writers of bytes, not of text. */
export const BINARY = ["docx", "odt", "epub", "epub2", "epub3", "pptx", "pdf", "chunkedhtml", "xlsx"] as const;

/** Whether a format is written as bytes. */
export const isBinary = (format: string) =>
  !/\.lua$/i.test(format) && (BINARY as readonly string[]).includes(format.toLowerCase().replace(/^pandoc:/, "").split(/[+-]/, 1)[0]!);

/** Options given, without those that aren't there, and `from` and `to` by
 *  those names. */
export type Given = Record<string, unknown> & { from?: string; to?: string };

/** The options of a call, checked as far as both engines need it. */
export function given(options: Options | undefined): Given {
  const out: Given = {};
  for (const [k, v] of Object.entries(options ?? {})) if (v !== null && v !== undefined) out[k] = v;
  for (const [key, alias] of [["from", "reader"], ["to", "writer"]] as const) {
    const format = out[key] ?? out[alias];
    delete out[alias];
    if (format === undefined) continue;
    if (typeof format !== "string") throw optionError(`${key}: a format's name, not ${JSON.stringify(format)}`);
    out[key] = format;
  }
  if (out["filters"] !== undefined && !Array.isArray(out["filters"]))
    throw new TypeError("filters is a list, not one filter: filters: [filter]");
  return out;
}

/** An error for options a method would override or ignore. */
export function refuse(options: Given, refused: (key: string) => boolean, method: string, why: string) {
  const keys = Object.keys(options).filter(refused);
  if (keys.length) throw new TypeError(`${method} doesn't take ${keys.map((k) => JSON.stringify(k)).join(", ")}: ${why}`);
}

const WITH_PANDOC = 'load({ pandoc }), with pandoc from "libpandoc-wasm"';

/** Who reads or writes a format: pandadown, pandoc, or neither ("json":
 *  panir does). By its name alone, and whether pandoc was given (`both`): an
 *  error for one that nobody has. */
export function engineOf(format: string, call: "read" | "write", both: boolean): "pandadown" | "json" | "pandoc" {
  const written = format.toLowerCase();
  const [name, extensions] = [written.split(/[+-]/, 1)[0]!, written.replace(/^[^+-]*/, "")];
  if (written === "json") return "json";
  const ours = written.endsWith(".lua") ? undefined
    : FORMATS.includes(name) ? name
    // (a bare name of pandadown's: without pandoc, there is one engine)
    : !both && FORMATS.includes(`pandadown:${name}`) && !(name === "html" && call === "read") ? `pandadown:${name}`
    : undefined;
  if (!ours) {
    if (/^pandadown:(?!.*\.lua$)/.test(written)) throw unknownFormat(format, call);
    if (both) return "pandoc";
    throw unknownFormat(format, call, `: pandadown doesn't ${call} it, so it needs pandoc: ${WITH_PANDOC}`);
  }
  if (ours === "pandadown:html") {
    if (call === "read") throw formatError(format, "pandadown:html is written, not read");
    if (extensions) throw formatError(format, `pandadown:html has no extensions (${extensions})`);
  }
  return "pandadown";
}

const kinds = { read: ["PandocUnknownReaderError", "input"], write: ["PandocUnknownWriterError", "output"] } as const;

function unknownFormat(format: string, call: "read" | "write", why = "") {
  const [kind, way] = kinds[call];
  return new PandocError(kind, `Unknown ${way} format '${format}'${why}`);
}

/** The options pandadown has, each with what its value must be. */
const PANDADOWN: Record<string, [(v: unknown) => boolean, string]> = {
  from: [() => true, ""],
  to: [() => true, ""],
  filters: [() => true, ""],
  wrap: [(v) => ["auto", "none", "preserve"].includes(v as string), '"auto", "none" or "preserve"'],
  columns: [(v) => Number.isInteger(v) && (v as number) >= 0, "a number, 0 or more"],
  "tab-stop": [(v) => Number.isInteger(v) && (v as number) >= 0, "a number, 0 or more"],
  "preserve-tabs": [(v) => typeof v === "boolean", "true or false"],
  sandbox: [(v) => typeof v === "boolean", "true or false"],
  timeout: [(v) => typeof v === "number" && v >= 0, "a number of seconds"],
};

/** Options of pandoc's readers with the values that ask for nothing: what a
 *  filter is told of the reader's options says them all. */
const NOTHING: Record<string, unknown> = { "default-image-extension": "", "indented-code-classes": [],
  "strip-comments": false, "track-changes": "accept" };

/** What these options ask that pandadown doesn't do, if anything. An error
 *  for a value that can't be. */
export function beyondPandadown(options: Given): string | undefined {
  for (const [key, value] of Object.entries(options)) {
    const option = Object.hasOwn(PANDADOWN, key) ? PANDADOWN[key] : undefined;
    if (option) {
      if (!option[0](value)) throw optionError(`${key}: ${option[1]}, not ${JSON.stringify(value)}`);
    } else if (!Object.hasOwn(NOTHING, key) || JSON.stringify(value) !== JSON.stringify(NOTHING[key]))
      return `the option "${key}" isn't pandadown's`;
  }
  const filter = (options["filters"] as unknown[] | undefined)?.find(isPandocs);
  return filter === undefined ? undefined : `the filter ${JSON.stringify(filter)} is pandoc's`;
}

/** An error for what `beyondPandadown` says, without pandoc. */
export const needsPandoc = (what: string) => optionError(`${what}, so it needs pandoc: ${WITH_PANDOC}`);

/** What makes a whole page of the output, or goes around it in one. */
const PAGE = ["standalone", "template", "include-in-header", "include-before-body", "include-after-body",
  "embed-resources", "self-contained"];

/** An error for a whole page of `pandadown:html`, a fragment in both engines. */
export function checkFragment(options: Given) {
  const { to } = options;
  const asked = (v: unknown) => v !== undefined && v !== false && !(Array.isArray(v) && v.length === 0);
  if (to && /^pandadown:html(?![^+-])/i.test(to) && PAGE.some((k) => asked(options[k]))) throw formatError(to, FRAGMENT);
}
