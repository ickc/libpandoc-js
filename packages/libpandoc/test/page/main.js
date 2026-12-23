const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
worker.onmessage = (e) => { window.result = e.data; };
worker.onerror = (e) => { window.result = e.message || "the worker failed"; };
