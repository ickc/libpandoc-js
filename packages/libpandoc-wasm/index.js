/** Where libpandoc.wasm is. Nothing is fetched until it is used. */
export const pandoc = new URL("./libpandoc.wasm", import.meta.url);
