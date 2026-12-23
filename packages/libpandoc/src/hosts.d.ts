// libpandoc's hosts (host/*.mjs), as far as they are used here.

/** node.mjs in Node, else browser.mjs (package.json, "imports"). */
declare module "#host" {
  export function load(module: WebAssembly.Module, options: object): Promise<import("./pandoc.ts").Host>;
}

/** browser.mjs. */
declare module "#page-host" {
  export { load } from "#host";
}

/** node-dir.mjs in Node. (Elsewhere it is never used, but a bundler looks
 *  for it: package.json gives it something without node:fs.) */
declare module "#node-dir" {
  /** A directory of the disk, to read, as a preopen named `name`. */
  export function nodeDirectory(path: string, name: string): unknown;
}

declare module "#wasm-filter" {
  export function wasmFilter(source: ArrayBuffer | Uint8Array | WebAssembly.Module, options: object):
    Promise<import("./filters.ts").WasmFilter>;
}
