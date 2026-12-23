// A WebAssembly module from where it is.

/** The module at a URL, compiled: from the disk in Node (`file:`), else
 *  fetched, and compiled as it comes. */
export async function compile(url: URL): Promise<WebAssembly.Module> {
  if (url.protocol === "file:" && globalThis.process?.versions?.node) {
    // (no import of node:fs, which a page's bundler would stop at)
    const { readFile } = process.getBuiltinModule("node:fs/promises");
    return WebAssembly.compile(await readFile(url));
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP status ${response.status}`);
  // (compiled as it comes only when the server says that it is wasm)
  return response.headers.get("content-type")?.startsWith("application/wasm")
    ? WebAssembly.compileStreaming(response)
    : WebAssembly.compile(await response.arrayBuffer());
}
