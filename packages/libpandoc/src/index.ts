/** pandoc for JavaScript: see DESIGN.md in the repository. */

import { Libpandoc, Sync } from "./library.ts";
import { compile } from "./module.ts";
import { Pandadown } from "./pandadown.ts";

export { PandocError } from "./errors.ts";
export type { Filter, FilterFunction, PandocFilter } from "./filters.ts";
export type { Libpandoc, Source, Sync } from "./library.ts";
export type { Options } from "./options.ts";

/** Load the library: pandadown, which reads and writes Markdown. */
export async function load(): Promise<Libpandoc> {
  const pandadown = new Pandadown(await compile(new URL("../pandadown.wasm", import.meta.url)));
  return new Libpandoc(new Sync(pandadown));
}
