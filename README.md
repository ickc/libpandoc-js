# libpandoc for JavaScript

[pandoc](https://pandoc.org) in JavaScript, in process: no `pandoc` executable, in
Node and in browsers, with filters written in JavaScript.

**Being built: both engines work, nothing here is published yet.**
[DESIGN.md](DESIGN.md) says what it will be.

Two engines behind one interface:

- [pandadown](https://github.com/ickc/pandadown), Markdown in Rust, small (0.6 MB to
  download) and fast;
- pandoc itself, compiled to WebAssembly by
  [libpandoc](https://github.com/ickc/libpandoc) (17 MB), fetched only when a conversion
  needs it.

Documents are [panir](https://github.com/ickc/panir)'s typed objects in both, and so are
the filters.

## Using it

```js
import { load } from "libpandoc";
import { pandoc } from "libpandoc-wasm"; // where the module is: nothing is fetched yet
import { Str } from "panir";

const lib = await load({ pandoc });
await lib.convert("*hi*", { from: "pfm", to: "pandadown:html" }); // pandadown alone
const upper = { Str: (s) => Str(s.text.toUpperCase()) };
await lib.convert("*hi*", { from: "pfm", to: "docx", filters: [upper] }); // pandoc, fetched now: bytes
```

A name chooses the engine: `pfm` and `pandadown:NAME` are pandadown's, the others pandoc's.
`load()` without pandoc is pandadown alone. A conversion blocks: in a page, run it in a Worker.

## Building

Needs Node 24 or later (26 to run the tests of pandoc's engine as they run in CI), and Rust with the `wasm32-wasip1` target.

```sh
node scripts/parts.mjs   # what it is made of, at the commits parts.json pins
npm ci
npm run build
npm test
npm run test:browsers  # needs `npm install --no-save playwright@1.65.1` and its browsers
```

## Licence

GPL-2.0-or-later ([COPYING.md](COPYING.md)), as pandoc.
