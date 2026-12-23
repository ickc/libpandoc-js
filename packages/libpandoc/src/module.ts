// A WebAssembly module from where it is.

/** Where a WebAssembly module is: a URL, a path in Node, its bytes, the
 *  module compiled, or a function giving one of these, perhaps later. */
export type ModuleSource = string | URL | ArrayBuffer | Uint8Array<ArrayBuffer> | WebAssembly.Module
  | (() => ModuleSource | Promise<ModuleSource>);

/** The module, compiled as it comes when it is fetched. */
export async function compile(source: ModuleSource): Promise<WebAssembly.Module> {
  const found = await find(source);
  if (found instanceof WebAssembly.Module) return found;
  if (!(found instanceof Response)) return WebAssembly.compile(found);
  // (compiled as it comes only when the server says that it is wasm)
  return found.headers.get("content-type")?.startsWith("application/wasm")
    ? WebAssembly.compileStreaming(found)
    : WebAssembly.compile(await found.arrayBuffer());
}

/** The module's bytes, or the module when it is compiled already. */
export async function bytesOf(source: ModuleSource) {
  const found = await find(source);
  return found instanceof Response ? found.arrayBuffer() : found;
}

async function find(source: ModuleSource): Promise<Response | ArrayBuffer | Uint8Array<ArrayBuffer> | WebAssembly.Module> {
  if (typeof source === "function") return find(await source());
  if (typeof source !== "string" && !(source instanceof URL)) return source;
  // (two letters or more: C:\ is a path)
  const url = /^[a-z][a-z\d+.-]+:/i.test(String(source));
  if (globalThis.process?.versions?.node && (!url || /^file:/i.test(String(source)))) {
    // (no import of node:fs, which a page's bundler would stop at)
    const { readFile } = process.getBuiltinModule("node:fs/promises");
    return readFile(url ? new URL(source) : source);
  }
  const response = await fetch(source);
  if (!response.ok) throw new Error(`${source}: HTTP status ${response.status}`);
  return response;
}
