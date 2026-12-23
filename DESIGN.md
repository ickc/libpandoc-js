# Design

What this package will be, and why. It is being built in the order at the end; where
building shows something else, this file changes with it.

## What was measured first

pandadown's HTML against pandoc 3.15's, from the same AST, on the 399 Markdown files of
this project's repositories:

| pandoc's options | the same bytes |
|---|---|
| its defaults | 144 |
| `--mathjax --wrap=preserve` | 343 |
| `--mathjax --wrap=preserve --syntax-highlighting=none` | 399 |

So the small engine cannot stand in for `html` unseen: the names have to say which.

## Names choose the engine, as in libpandoc-rs

- `pfm`, `pandadown:NAME`: pandadown. `pandoc:NAME`: pandoc.
- A bare name (`commonmark_x`, `html`, `latex`): pandoc's where the caller gave pandoc,
  else pandadown's, else an error that names the format and says what to give.
- `json`: neither's; panir reads and writes it.
- New: **`pandadown:html`**, what `pandoc -t html` writes with the three options above.
  A fragment: a whole page (`standalone`, a template) is an error that points to `html`.
  The Rust and Python libraries are to have it too, so that a name means one thing
  everywhere.
- Whether pandoc happens to be loaded already never changes an output, nor what a filter is
  told (`PANDOC_VERSION` too, a constant that the tests compare with the module's).

## Two packages, one repository

- **`libpandoc`**: the interface, pandadown's wasm (0.45 MB with brotli, 0.58 MB with gzip), the hosts.
- **`libpandoc-wasm`**: `libpandoc.wasm` (17 MB compressed), its notices, and its URL. No code.
  A GitHub release cannot serve a page (no CORS); npm's mirrors can.
- `libpandoc/wasm/*.mjs` stay in libpandoc, which tests with them and builds Pyodide's
  from them. The package takes them from a pinned commit when it is built, builds
  pandadown's module from another, and takes `libpandoc.wasm` from a release by its
  SHA-256 (`parts.json`). Nothing is copied into git.
- `panir` is an ordinary dependency (`^0.2.0`); until it is on npm, npm
  finds it as a workspace, checked out at a pinned commit.

## The interface

```js
import { load } from "libpandoc";
import { pandoc } from "libpandoc-wasm";           // where the module is; nothing is fetched yet

const small = await load();                        // pandadown alone
const lib = await load({ pandoc });                // pandoc fetched at the first call that needs it

await lib.convert("*hi*", { from: "pfm", to: "pandadown:html" });
await lib.convert(text, { from: "pfm", to: "docx", filters: [upper] });   // bytes
const doc = await lib.read(text, "pfm");           // panir's Pandoc
await lib.write(doc, "latex");
```

- The words and their order are Python's: `convert(source, options)`, `read(source, from,
  options)`, `readMany`, `write(doc, to, options)`, `query`. Options are pandoc's
  defaults-file keys as pandoc spells them, with one spelling.
- **Every method is asynchronous, and `lib.sync` has the same ones synchronous**: a method
  loads what the call needs, then calls its twin. `lib.sync` throws if the engine is not
  loaded (`await lib.loadPandoc()` loads it). A filter is synchronous, because pandoc calls
  it from inside a run, so it is given `lib.sync`. (A conversion by pandadown whose filter
  asks pandoc for something doesn't load it: `loadPandoc` first.)
- **Filters**, in `options.filters`, mixed and in order: panir's filter objects; functions
  `(doc, conversion, sync)` that change the document or return one; wasm filters; pandoc's
  own (a Lua path, `"citeproc"`, `"panclude"`), which need pandoc. The same in both engines.
  Consecutive ones of this process share one exchange with pandoc and one document. What
  a wasm filter writes is read by panir, so there is no switch to have pandoc check it
  (`$LIBPANDOC_SEPARATE_FILTERS` of the other libraries does nothing here).
- **A wasm filter** is `await wasmFilter(source, { name, env, maxMemory, preopens, stderr })`. What it
  asks of pandoc goes to this library's engines by the same names, without files.
- **Errors**: `PandocError` with `kind`, pandoc's constructor names, in both engines. What
  a filter throws comes out of `convert` as it is, as in Python. After a `StoppedError` (out of memory),
  the next call loads a new instance.
- **The output's type** follows from a format written as a literal: bytes for `docx+styles`, a string for
  `latex`; for a format that is just a `string`, either.
- **Warnings** of pandoc's: `load({ onWarning })` is given each, `{ message, type, ... }`, in the words
  of the Python library's; by default `console.warn`. pandadown has none.
- **An option pandadown does not have** sends the conversion through pandoc, with pandadown's
  formats registered there; without pandoc it is an error naming the option. None is ignored.
  (Four of the readers' options are taken with the values that ask for nothing, as
  `"strip-comments": false`: a filter is told them, and reads fragments with them.)
- Files: none by default. Node may open directories (`load({ pandoc, preopens: { "/work": "." } })`),
  a page may give files in memory (`load({ pandoc, files: { "/tmp/a.bib": text } })`), as the
  hosts do. (On Windows, node:wasi can't list a folder: there Node uses the page's host,
  its `/tmp` in memory, and the directories opened are read only.) pandadown's command can't be told their names, so `rebase_relative_paths` with
  `input-files` is an error.
- `lib.close()`, and `using`: pandoc's instance is freed, and a call that needs it fails.

## Stages

1. The repository, CI, the build from pinned parts.
2. pandadown's engine: names, options, filters, `lib.sync`, errors. Node and three browsers.
3. pandoc's engine on demand; formats registered; wasm filters; `libpandoc-wasm`.
4. Checks: every conversion possible both ways gives the same bytes and tells a filter the
   same `Conversion`; panir-filters' TypeScript ports; time and memory;
   the README's examples as tests; the release workflow.

Not in it: cancelling or a worker of its own (a page runs it in a Worker), the directory
sandbox (a browser is one), a native addon.
