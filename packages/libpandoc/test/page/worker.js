import { load, wasmFilter } from "libpandoc";
import { pandoc } from "libpandoc-wasm";
import { Str } from "panir";

const upper = { Str: (s) => Str(s.text.toUpperCase()) };
try {
  const lib = await load({ pandoc });
  const filter = await wasmFilter(new URL("/filter.wasm", self.location.origin), { env: { DO: "upper" } });
  const page = { from: "pfm", to: "pandadown:html" };
  postMessage([
    await lib.convert("*hi*", page),
    await lib.convert("*hi*", { ...page, filters: [upper] }),
    await lib.convert("*hi*", { ...page, filters: [filter] }),
    await lib.convert("*hi*", { from: "pfm", to: "latex", filters: [upper] }),
  ]);
} catch (e) {
  postMessage(String(e.stack ?? e));
}
