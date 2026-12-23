/** pandoc for JavaScript: see DESIGN.md in the repository. */

import { Engines } from "./engines.ts";
import { Libpandoc } from "./library.ts";
import { compile } from "./module.ts";
import type { ModuleSource } from "./module.ts";
import { Pandadown } from "./pandadown.ts";
import { Pandoc } from "./pandoc.ts";
import type { Files, Warning } from "./pandoc.ts";

export { PandocError, StoppedError } from "./errors.ts";
export { wasmFilter } from "./filters.ts";
export type { Filter, FilterFunction, PandocFilter, WasmFilter, WasmFilterOptions } from "./filters.ts";
export type { Libpandoc, Source, Sync } from "./library.ts";
export type { ModuleSource } from "./module.ts";
export type { Options } from "./options.ts";
export type { Warning } from "./pandoc.ts";

/** What `load` takes. */
export interface LoadOptions extends Files {
  /** Where pandoc's module is: `pandoc` of the package `libpandoc-wasm`.
   *  It is fetched and compiled at the first call that needs it. Without
   *  it, pandadown is all there is. */
  pandoc?: ModuleSource | undefined;
  /** Given each warning of pandoc's, before the call returns or throws. By
   *  default `console.warn`. (pandadown has none.) */
  onWarning?: ((warning: Warning) => void) | undefined;
}

/** Load the library: pandadown, which reads and writes Markdown, and with
 *  `pandoc` pandoc too, when it is first needed. */
export async function load({ pandoc, preopens, files, onWarning }: LoadOptions = {}): Promise<Libpandoc> {
  const node = globalThis.process?.versions?.node !== undefined;
  if (node ? files : preopens)
    throw new TypeError(node ? "files are a page's: in Node, preopens" : "preopens are Node's: in a page, files");
  const pandadown = new Pandadown(await compile(new URL("../pandadown.wasm", import.meta.url)));
  const warn = onWarning ?? (({ message }) => console.warn(`pandoc: ${message}`));
  return new Libpandoc(new Engines(pandadown,
    pandoc === undefined ? undefined : new Pandoc(pandoc, { preopens, files }, pandadown, warn)));
}
