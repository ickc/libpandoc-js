# libpandoc for JavaScript

[pandoc](https://pandoc.org) in JavaScript, in process: no `pandoc` executable, in
Node and in browsers, with filters written in JavaScript.

**Being built: nothing here is published yet, and pandadown's engine is all that works.**
[DESIGN.md](DESIGN.md) says what it will be.

Two engines behind one interface:

- [pandadown](https://github.com/ickc/pandadown), Markdown in Rust, small (0.6 MB to
  download) and fast;
- pandoc itself, compiled to WebAssembly by
  [libpandoc](https://github.com/ickc/libpandoc) (17 MB), fetched only when a conversion
  needs it.

Documents are [panir](https://github.com/ickc/panir)'s typed objects in both, and so are
the filters.

## Building

Needs Node 24 or later (26 to run the tests of pandoc's engine as they run in CI), and Rust with the `wasm32-wasip1` target.

```sh
node scripts/parts.mjs   # what it is made of, at the commits parts.json pins
npm ci
npm run build
npm test
```

## Licence

GPL-2.0-or-later ([COPYING.md](COPYING.md)), as pandoc.
