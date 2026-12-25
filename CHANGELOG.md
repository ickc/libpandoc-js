# Changelog

One version for both packages (`RELEASING.md`).

## 0.1.0 (unreleased)

The first version, an alpha: names may still change.

- pandadown and pandoc 3.15 behind one interface: `convert`, `read`, `readMany`, `write` and `query`,
  and the same synchronous in `lib.sync`, in Node 24 or later and in browsers. pandoc is
  fetched when a conversion needs it.
- `pandadown:html`: pandadown's HTML, the bytes of pandoc's with three options.
- Files (`input-files`) read by pandadown through pandoc are named to it, so
  `rebase_relative_paths` works and pfm reads a metadata block at the top of each.
- Filters in both engines: panir's objects, functions, WebAssembly; pandoc's own with pandoc.
- `load({ onWarning })` for pandoc's warnings; the type of an output follows from its format.
