// A page (test/page) built by Vite, by Vite's development server and by
// esbuild, in Chromium: the package as one's own project has it.
//
//   npm install --no-save playwright@1.65.1 vite@8.4.5 esbuild@0.28.2
//   npx playwright install chromium
//   node test/bundlers.ts
import assert from "node:assert/strict";
import { copyFileSync, cpSync, createReadStream, existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import { filterWasm } from "./wasm.ts";

const out = mkdtempSync(join(tmpdir(), "libpandoc-js-bundlers-"));
// a project with the packages installed, not linked (which Vite treats otherwise)
const project = join(out, "project");
const modules = join(project, "node_modules");
cpSync(fileURLToPath(new URL("page", import.meta.url)), project, { recursive: true });
for (const name of ["libpandoc", "libpandoc-wasm", "panir", "@bjorn3/browser_wasi_shim"])
  cpSync(fileURLToPath(new URL(`../../../node_modules/${name}/`, import.meta.url)), join(modules, name),
    { recursive: true, dereference: true, filter: (path) => !/[\\/](src|test)$/.test(path) });
const filter = filterWasm();
// (not dependencies: installed for this test alone)
const [{ chromium }, vite, esbuild] = await Promise.all(["playwright", "vite", "esbuild"].map((name) => import(name)));

/** What the README says a project of Vite's needs. */
const config = { worker: { format: "es" } };
const common = { ...config, root: project, configFile: false, logLevel: "warn", cacheDir: join(out, "cache") };

async function inVite(folder: string) {
  await vite.build({ ...common, build: { outDir: folder, emptyOutDir: true, target: "es2022" } });
}

/** And one of esbuild's: the modules copied to where the scripts look. */
async function inEsbuild(folder: string) {
  const { warnings } = await esbuild.build({ entryPoints: [join(project, "main.js"), join(project, "worker.js")],
    bundle: true, format: "esm", splitting: true, target: "es2022", outdir: join(folder, "js") });
  assert.deepEqual(warnings, []);
  copyFileSync(join(modules, "libpandoc", "pandadown.wasm"), join(folder, "pandadown.wasm"));
  copyFileSync(join(modules, "libpandoc-wasm", "libpandoc.wasm"), join(folder, "js", "libpandoc.wasm"));
  writeFileSync(join(folder, "index.html"), '<script type="module" src="js/main.js"></script>');
}

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm" };
function serve(folder: string) {
  writeFileSync(join(folder, "filter.wasm"), filter);
  const server = createServer((request, response) => {
    const path = normalize(new URL(request.url!, "http://localhost").pathname);
    const file = join(folder, path.endsWith("/") ? "index.html" : path);
    if (!existsSync(file)) return response.writeHead(404).end();
    createReadStream(file).pipe(response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "" }));
  }).listen(0, "127.0.0.1");
  return new Promise<{ url: string; close(): void }>((resolve) => server.once("listening", () =>
    resolve({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, close: () => server.close() })));
}

async function develop() {
  const plugin = { name: "filter", configureServer(server: any) {
    server.middlewares.use("/filter.wasm", (_: unknown, response: any) =>
      response.writeHead(200, { "content-type": "application/wasm" }).end(filter));
  } };
  const server = await vite.createServer({ ...common, plugins: [plugin], server: { port: 0, host: "127.0.0.1" } });
  await server.listen();
  return { url: server.resolvedUrls.local[0] as string, close: () => server.close() };
}

const browser = await chromium.launch();
try {
  for (const [name, start] of Object.entries({
    vite: async () => { await inVite(join(out, "vite")); return serve(join(out, "vite")); },
    "vite's server": develop,
    esbuild: async () => { await inEsbuild(join(out, "esbuild")); return serve(join(out, "esbuild")); },
  })) {
    const server = await start();
    const tab = await browser.newPage();
    // (twice: Vite's server bundles what it met the first time)
    for (const time of ["first", "second"]) {
      await tab.goto(server.url);
      const result = await (await tab.waitForFunction("window.result", undefined, { timeout: 120_000 })).jsonValue();
      assert.deepEqual(result, ["<p><em>hi</em></p>\n", "<p><em>HI</em></p>\n", "<p><em>HI</em></p>\n", "\\emph{HI}\n"], `${name}, ${time}`);
    }
    await tab.close();
    await server.close();
    console.log(`${name}: ok`);
  }
  for (const [folder, scripts] of [["vite", "assets"], ["esbuild", "js"]] as const)
    console.log(`${folder}: ${readdirSync(join(out, folder, scripts)).filter((f) => f.endsWith(".js"))
      .reduce((sum, f) => sum + statSync(join(out, folder, scripts, f)).size, 0)} bytes of scripts`);
} finally {
  await browser.close();
  rmSync(out, { recursive: true });
}
