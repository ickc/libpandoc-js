// Both engines in a page's Worker, and the README's page, in Chromium, Firefox and WebKit: the
// package as it is built, from a server that writes the imports' names as
// paths, as a bundler would.
//
//   npm install --no-save playwright@1.65.1 && npx playwright install
//   node test/browsers.ts [chromium firefox webkit]
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import { pageFile } from "./readme.ts";
import { filterWasm } from "./wasm.ts";

/** Runs in the Worker (as text: it uses nothing from here). */
async function worker() {
  const at = (path: string) => new URL(path, self.location.origin).href;
  const { load, wasmFilter } = await import(at("/libpandoc/dist/index.js")) as typeof import("../src/index.ts");
  const { Str } = await import(at("/panir/dist/index.js")) as typeof import("panir");
  const { pandoc } = await import(at("/libpandoc-wasm/index.js")) as typeof import("libpandoc-wasm");
  const failures: string[] = [];
  let checks = 0;
  const check = async (name: string, got: () => unknown, wanted: unknown) => {
    checks++;
    let result: unknown;
    try {
      result = await got();
    } catch (e) {
      result = `${(e as Error).name}: ${(e as Error).message}`;
    }
    if (JSON.stringify(result) !== JSON.stringify(wanted))
      failures.push(`${name}: ${JSON.stringify(result)}, not ${JSON.stringify(wanted)}`);
  };
  const fetched = async () => (await fetch("/fetched")).json() as Promise<number>;

  const upper = { Str: (s: { text: string }) => Str(s.text.toUpperCase()) };
  const filter = await wasmFilter(at("/filter.wasm"), { name: "filter.wasm", env: { DO: "upper" } });
  const small = await load();
  const lib = await load({ pandoc, files: { "/tmp/in.md": "*file*", "/tmp/link.md": "[a](b.md)" } });
  const text = "# hi {#a}\n\n| a | *b* |\n|---|----|\n| 漢字 | `d` |\n\n" + "hi *hi* [hi](u) 😀\n".repeat(200);
  const page = { from: "pfm", to: "pandadown:html", filters: [upper, filter] };
  const html = await small.convert(text, page) as string;
  await check("pandadown", () => [html.includes('<h1 id="a">HI</h1>'), html.includes("<td>漢字</td>")], [true, true]);
  await check("without pandoc", () => small.convert("a", { from: "pfm", to: "latex" }).catch((e: { kind: string }) => e.kind),
    "PandocUnknownWriterError");
  await check("pandadown, pandoc given", async () => await lib.convert(text, page) === html, true);
  await check("pandoc isn't fetched before it is needed", fetched, 0);
  await check("pandoc", () => Promise.all([lib.convert("*a*"), lib.convert("*a*", { from: "pfm", to: "latex" })]),
    ["<p><em>a</em></p>\n", "\\emph{a}\n"]);
  await check("pandoc is fetched once", fetched, 1);
  await check("the same by both", async () => await lib.convert(text, { ...page, "fail-if-warnings": false }) === html, true);
  await check("a docx", async () => lib.convert(await lib.convert("*a*", { from: "pfm", to: "docx" }), { from: "docx", to: "pfm" }), "*a*\n");
  await check("a file in memory", () => lib.convert(null, { "input-files": ["/tmp/in.md"] }), "<p><em>file</em></p>\n");
  await check("its name is pandadown's too", () => lib.convert(null,
    { from: "pfm+rebase_relative_paths", to: "html", "input-files": ["/tmp/link.md"] }),
    '<p><a href="/tmp/b.md">a</a></p>\n');
  await check("what a filter throws", () => lib.convert("a", { filters: [() => { throw new RangeError("mine"); }] }), "RangeError: mine");
  await check("directories are Node's", () => load({ preopens: {} }), "TypeError: preopens are Node's: in a page, files");
  lib.close();
  await check("closed", () => lib.convert("a"), "Error: pandoc was closed: load the library again");
  postMessage({ checks, failures });
}

const package_ = fileURLToPath(new URL("..", import.meta.url));
const directory = (specifier: string) => fileURLToPath(new URL(".", import.meta.resolve(specifier)));
/** The served folders, and the imports' names as paths in them. */
const FOLDERS: Record<string, string> = { libpandoc: package_, "libpandoc-wasm": directory("libpandoc-wasm"),
  panir: join(directory("panir"), ".."), shim: directory("@bjorn3/browser_wasi_shim") };
const IMPORTS: Record<string, string> = { "#host": "/libpandoc/host/browser.mjs", "#wasm-filter": "/libpandoc/host/wasm-filter.mjs",
  libpandoc: "/libpandoc/dist/index.js", "libpandoc-wasm": "/libpandoc-wasm/index.js", panir: "/panir/dist/index.js", "@bjorn3/browser_wasi_shim": "/shim/index.js" };
const TYPES: Record<string, string> = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm" };
/** A script with its imports' names as paths. */
const script = (text: string) => text.replace(/((?:from|import)\s*\(?\s*)"([^"./][^"]*)"/g,
  (all, before: string, specifier: string) => (IMPORTS[specifier] ? `${before}"${IMPORTS[specifier]}"` : all));
const WRITTEN: Record<string, [type: string, body: string | Uint8Array]> = {
  "/": ["text/html", `<!doctype html><script type="module">
    const worker = new Worker("/worker.js", { type: "module" });
    worker.onmessage = (e) => { window.result = e.data; };
    worker.onerror = (e) => { window.result = { checks: 0, failures: [e.message || "the worker failed"] }; };
  </script>`],
  "/worker.js": ["text/javascript", `(${worker})().catch((e) => postMessage({ checks: 0, failures: [String(e?.stack ?? e)] }));`],
  "/filter.wasm": ["application/wasm", filterWasm()],
  "/readme/": ["text/html", '<!doctype html><body><script type="module" src="main.js"></script>'],
  "/readme/main.js": ["text/javascript", pageFile("main.js")],
  "/readme/worker.js": ["text/javascript", script(pageFile("worker.js"))],
};

let fetched = 0;
const server = createServer((request, response) => {
  const path = normalize(new URL(request.url!, "http://localhost").pathname).replaceAll("\\", "/");
  const send = (type: string, body: string | Uint8Array) => response.writeHead(200, { "content-type": type }).end(body);
  if (path === "/fetched") return send("application/json", String(fetched));
  const written = WRITTEN[path];
  if (written) return send(...written);
  const [, name = "", rest = ""] = /^\/([\w-]+)\/(.+)$/.exec(path) ?? [];
  const file = join(FOLDERS[name] ?? package_, rest);
  const type = TYPES[extname(file)];
  if (!(name in FOLDERS) || !type || !existsSync(file)) return response.writeHead(404).end();
  if (path === "/libpandoc-wasm/libpandoc.wasm") fetched++;
  if (type !== "text/javascript") return createReadStream(file).pipe(response.writeHead(200, { "content-type": type }));
  return send(type, script(readFileSync(file, "utf8")));
}).listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));

/** Playwright, as far as it is used here: it isn't a dependency. */
interface Browser {
  version(): string;
  newPage(): Promise<{
    goto(url: string): Promise<unknown>;
    waitForFunction(f: string, arg?: unknown, options?: { timeout: number }): Promise<{ jsonValue(): Promise<unknown> }>;
  }>;
  close(): Promise<void>;
}
const playwright = await import("playwright" as string) as Record<string, { launch(): Promise<Browser> }>;
const asked = process.argv.slice(2);
for (const name of asked.length ? asked : ["chromium", "firefox", "webkit"]) {
  fetched = 0;
  const start = performance.now();
  const browser = await playwright[name]!.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    const result = await (await page.waitForFunction("window.result", undefined, { timeout: 120_000 })).jsonValue();
    const { checks, failures } = result as { checks: number; failures: string[] };
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/readme/`);
    const shown = await (await page.waitForFunction("document.body.textContent.trim()", undefined, { timeout: 60_000 })).jsonValue();
    if (shown !== "<p><em>hi</em></p>") failures.push(`the README's page: ${shown}`);
    console.log(`${name} ${browser.version()}: ${checks - failures.length} of ${checks} checks, ${Math.round(performance.now() - start)} ms`);
    for (const failure of failures) console.log(`  ${failure}`);
    if (failures.length || !checks) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}
server.close();
