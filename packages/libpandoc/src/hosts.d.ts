// libpandoc's hosts (host/*.mjs), as far as they are used here.

/** node.mjs in Node, else browser.mjs (package.json, "imports"). */
declare module "#host" {
  export function load(module: WebAssembly.Module, options: object): Promise<import("./pandoc.ts").Host>;
}

declare module "#wasm-filter" {
  export function wasmFilter(source: ArrayBuffer | Uint8Array | WebAssembly.Module, options: object):
    Promise<import("./filters.ts").WasmFilter>;
}
