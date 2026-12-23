// What a filter is told of the conversion it runs in, and how it reads a
// text as that conversion reads its input.

import type { Conversion } from "panir";

import type { Given } from "./options.ts";

/** pandoc's version, that of the module of `libpandoc-wasm`. */
export const PANDOC_VERSION = "3.15";

/** libpandoc's context of a filter (libpandoc.h): `Conversion.fromContext` reads it. */
export type FilterContext = Record<string, unknown>;

/** The context of a conversion by pandadown: what pandoc says to a filter in
 *  the same conversion, its defaults included. (The tests compare them.) */
export function contextOf(options: Given, from: string, to: string): FilterContext {
  // (pandoc's own extensions of a format; it knows none of pandadown's)
  const extensions = (format: string) => (format === "json" ? ["auto_identifiers"] : []);
  const columns = options["columns"] ?? 72;
  const tabStop = options["tab-stop"] ?? 4;
  return {
    format: to.toLowerCase().split(/[+-]/, 1)[0]!.replace(/^.*:/, ""),
    "input-format": from,
    "output-format": to,
    sandbox: options["sandbox"] ?? false,
    "reader-options": {
      abbreviations: ABBREVIATIONS.split(" "),
      columns,
      "default-image-extension": "",
      extensions: extensions(from),
      "indented-code-classes": [],
      standalone: false,
      "strip-comments": false,
      "tab-stop": tabStop,
      "track-changes": "accept-changes",
      "typst-inputs": [],
    },
    "writer-options": {
      "chunk-template": "%s-%i.html",
      "cite-method": "citeproc",
      columns,
      dpi: 96,
      "email-obfuscation": "none",
      "epub-fonts": [],
      "epub-metadata": null,
      "epub-subdirectory": "EPUB",
      "epub-title-page": true,
      extensions: extensions(to),
      "figure-caption-position": "below",
      "highlight-method": "default",
      "html-q-tags": false,
      "identifier-prefix": "",
      incremental: false,
      "link-images": false,
      "list-of-figures": false,
      "list-of-tables": false,
      "list-tables": false,
      "math-method": "mathml",
      "number-offset": [],
      "number-sections": false,
      "prefer-ascii": false,
      "reference-doc": null,
      "reference-links": false,
      "reference-location": "end-of-document",
      "section-divs": false,
      "setext-headers": false,
      "slide-level": null,
      "split-level": 1,
      "tab-stop": tabStop,
      "table-caption-position": "above",
      "table-of-contents": false,
      template: null,
      "toc-depth": 3,
      "top-level-division": "top-level-default",
      variables: { curdir: "/", outputfile: "-", "pandoc-version": PANDOC_VERSION, sourcefile: ["-"] },
      "wrap-text": `wrap-${(options["wrap"] as string | undefined) ?? "auto"}`,
    },
  };
}

const ABBREVIATIONS = "Apr. Aug. Bros. Capt. Co. Corp. Dec. Dr. Feb. Fr. Gen. Gov. Hon. Inc. Jan. Jr. Jul. Jun. Ltd. "
  + "M.A. M.D. Mar. Mr. Mrs. Ms. No. Nov. Oct. Ph.D. Pres. Prof. Rep. Rev. Sen. Sep. Sept. Sgt. Sr. St. aet. aetat. al. "
  + "bk. c. cf. ch. chap. chs. col. cp. d. e.g. ed. eds. esp. f. fasc. ff. fig. fl. fol. fols. i.e. ill. incl. n. n.b. "
  + "nn. p. pp. pt. q.v. s.v. s.vv. saec. sec. univ. viz. vol. vs.";

/** The conversion's options that also apply to reading a fragment of it. */
const READ = ["abbreviations", "data-dir", "default-image-extension", "indented-code-classes", "resource-path",
  "strip-comments", "tab-stop", "track-changes"];

/** What `readMany` takes. */
export const READ_MANY = new Set([...READ, "from", "preserve-tabs", "sandbox", "timeout"]);

/** The reader's options, as a filter is told them, that have an option's
 *  key, with the values that say nothing. */
const READER: Record<string, unknown> = { "default-image-extension": "", "indented-code-classes": [],
  "strip-comments": false, "tab-stop": 4 };

/** The options to read a fragment as `conversion` reads its input: its
 *  format and the options that affect reading; its tabs kept, as Lua's
 *  `pandoc.read`; and in pandoc's sandbox when the conversion is, or when
 *  that can't be told. */
export function readOptions(conversion: Conversion): Given {
  const { options, readerOptions, sandbox, inputFormat } = conversion;
  const out: Given = {};
  if (options) {
    for (const k of READ) if (options[k] !== undefined && options[k] !== null) out[k] = options[k];
  } else if (readerOptions) {
    for (const [k, nothing] of Object.entries(READER))
      if (k in readerOptions && String(readerOptions[k]) !== String(nothing)) out[k] = readerOptions[k];
    const changes = /^(reject|all)-changes$/.exec(String(readerOptions["track-changes"]));
    if (changes) out["track-changes"] = changes[1];
  }
  const asked = options?.["sandbox"] ?? false;
  if (sandbox === true || asked !== false || (sandbox === undefined && !options)) out["sandbox"] = true;
  out["preserve-tabs"] = true;
  const from = inputFormat ?? options?.["from"] ?? options?.["reader"];
  out.from = typeof from === "string" ? from : "markdown";
  return out;
}
