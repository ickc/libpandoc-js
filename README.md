# libpandoc for JavaScript

[pandoc](https://pandoc.org) in JavaScript, in process: no `pandoc` executable, in Node
and in browsers, with filters written in JavaScript.

```js
import { load } from "libpandoc";
import { pandoc } from "libpandoc-wasm";

const lib = await load({ pandoc });
await lib.convert("*hi*", { from: "pfm", to: "latex" }); // "\\emph{hi}\n"
```

**Not on npm yet**: until it is, build it from this repository ([below](#building)).

```sh
npm install libpandoc libpandoc-wasm
```

Node 24 or later, or a browser of today. TypeScript's types are included.

## Two engines

| | what it does | to download |
|---|---|---|
| [pandadown](https://github.com/ickc/pandadown) | Markdown to Markdown, HTML and pandoc's JSON; in Rust, fast | 0.45 MB (brotli; 0.58 MB with gzip) |
| pandoc itself, by [libpandoc](https://github.com/ickc/libpandoc) | all of pandoc's formats and options | 17 MB (62 MB on disk) |

The first is in the package `libpandoc`, the second in `libpandoc-wasm`. `load({ pandoc })`
fetches nothing of pandoc: the first conversion that needs it does, once. `load()` is
pandadown alone, and what needs pandoc is then an error.

A format's name chooses the engine:

| name | |
|---|---|
| `pfm` | pandadown's Markdown: `commonmark_x` with the rest of pandoc's Markdown on top |
| `pandadown:commonmark_x`, `pandadown:commonmark`, `pandadown:gfm`, `pandadown:pfm` | pandadown |
| `pandadown:html` | pandadown's HTML: a fragment, as `pandoc -t html --mathjax --wrap=preserve --syntax-highlighting=none` writes it |
| `html`, `latex`, `docx`, ..., `pandoc:html` | pandoc |
| `json` | pandoc's JSON, read and written by either |

Without pandoc, `html` and the other bare names that pandadown has are pandadown's. A
conversion is pandadown's when both its formats are, and every option is one it has; else
pandoc does it, with pandadown's formats added to its own. The output is the same.

## Converting

The options are those of [pandoc's defaults files](https://pandoc.org/MANUAL.html#defaults-files),
by the same names. A text format gives a string, the others (`docx`, `epub`, ...) bytes.

```js
const text = "# Title\n\nSome *text*.\n";
const html = await lib.convert(text, { to: "html", standalone: true, metadata: { title: "Title" } });
const docx = await lib.convert(text, { from: "pfm", to: "docx" }); // a Uint8Array
await lib.convert(docx, { from: "docx", to: "pandadown:commonmark" }); // "# Title\n\nSome *text*.\n"

const doc = await lib.read(text, "pfm"); // panir's Pandoc
doc.blocks.length; // 2
await lib.write(doc, "rst"); // "Title\n=====\n\nSome *text*.\n"

const docs = await lib.readMany(["a", "b"], "commonmark"); // one call for many texts
await lib.query("version"); // "3.15"
```

- Every method has a synchronous twin in `lib.sync`, for an engine already loaded
  (`await lib.loadPandoc()` loads pandoc).
- Errors are `PandocError`, their `kind` pandoc's name for it (`PandocUnknownReaderError`).
- pandoc's warnings (an image not found) go to `console.warn`, or to a function of yours:
  `load({ pandoc, onWarning: ({ message, type }) => ... })`.
- `lib.close()`, or `using lib = await load(...)`, frees pandoc's memory.

## Filters

A document is made of [panir](https://github.com/ickc/panir)'s typed objects. A filter is an
object of functions by node type, or one function of the document; it may change the node, or
return what takes its place. It is the same in both engines.

```js
import { Str } from "panir";

const upper = { Str: (s) => Str(s.text.toUpperCase()) };
const titled = (doc, conversion, sync) => {
  if (conversion.format === "latex") doc.blocks.unshift(...sync.read("*Draft*", "pfm").blocks);
};
await lib.convert("*hi*", { from: "pfm", to: "pandadown:html", filters: [upper] }); // "<p><em>HI</em></p>\n"
await lib.convert("hi", { from: "pfm", to: "latex", filters: [upper, titled] }); // "\\emph{Draft}\n\nHI\n"
```

Filters are synchronous, so what they ask the library goes to `sync`, which is `lib.sync`.
pandoc's own go in the same list: `"citeproc"`, or a Lua filter's path.

A filter compiled to WebAssembly (a JSON filter built for `wasm32-wasip1`) sees the document
and nothing else, neither files nor the environment, unless you give it:

```js
import { wasmFilter } from "libpandoc";

const filter = await wasmFilter("filter.wasm", { env: { DO: "upper" } }); // or a URL, or bytes
await lib.convert("hi", { from: "pfm", to: "pandadown:html", filters: [filter] }); // "<p>HI</p>\n"
```

## Files

pandoc sees no file unless you give it: in Node a directory, under the name it has for pandoc;
in a page the files themselves, in memory.

```js
const withFiles = await load({ pandoc, preopens: { "/work": "." } }); // in a page: files: { "/tmp/a.md": "*hi*" }
await withFiles.convert(null, { "input-files": ["/work/a.md"], from: "pfm", to: "html" }); // "<p><em>hi</em></p>\n"
```

pandoc may write in a directory given so (on Windows it may only read).

## In a page

A conversion blocks, so run it in a Worker:

```js
// worker.js
import { load } from "libpandoc";
import { pandoc } from "libpandoc-wasm";

const loading = load({ pandoc });
self.onmessage = async ({ data: { id, text, options } }) => {
  try {
    postMessage({ id, output: await (await loading).convert(text, options) });
  } catch (error) {
    postMessage({ id, error: String(error) });
  }
};
```

```js
// main.js
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
worker.onmessage = ({ data }) => { document.body.textContent = data.output ?? data.error; };
worker.postMessage({ id: 1, text: "*hi*", options: { from: "pfm", to: "pandadown:html" } });
```

HTML converted from a text you don't trust may hold scripts: sanitize it before showing it.

With Vite, the configuration needs `worker: { format: "es" }`. With esbuild (`--format=esm
--splitting`), copy the two modules to where the scripts look for them:
`libpandoc-wasm/libpandoc.wasm` beside the scripts, `libpandoc/pandadown.wasm` one folder up.

## Time and memory

500 KB of Markdown, the median of 7 conversions once loaded, and the most memory the whole process
took (Node 26, AMD Ryzen 9 9950X; Node alone takes 0.2 GB):

| | time | memory |
|---|---|---|
| `pfm` to `pandadown:html` | 17 ms | 0.2 GB |
| the same with a JavaScript filter on every word | 0.11 s | 0.3 GB |
| `pfm` to `latex`, with pandoc | 0.7 s | 0.5 GB |

The first conversion with pandoc takes about half a second more, to load it.

## What is not there

- Stopping a conversion that runs: end its Worker. (pandoc's own `timeout` option works.)
- PDF: pandoc runs another program for it, and there is none here.
- pandoc's sandbox of directories, and pandoc as native code, which is about four times faster: the
  libraries for [Python](https://github.com/ickc/libpandoc-python) and
  [Rust](https://github.com/ickc/libpandoc-rs) have both.

## Building

Needs Node 26 and Rust with the `wasm32-wasip1` target.

```sh
node scripts/parts.mjs   # what it is made of, at the commits parts.json pins
npm ci
npm run build
npm test
```

`npm run test:browsers` and `npm run test:bundlers` say in `packages/libpandoc/test/` what they
need installed. [DESIGN.md](DESIGN.md) says why things are as they are, [RELEASING.md](RELEASING.md)
how a version is released.

## Licence

GPL-2.0-or-later ([COPYING.md](COPYING.md)), as pandoc. The notices of what the two modules are
built from are in the packages: `host/pandadown-*-NOTICES.*`, and `libpandoc-wasm`'s
`THIRD-PARTY-NOTICES.txt`.
