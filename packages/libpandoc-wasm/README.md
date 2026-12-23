# libpandoc-wasm

[pandoc](https://pandoc.org) as WebAssembly, for the package
[`libpandoc`](https://www.npmjs.com/package/libpandoc): `libpandoc.wasm` and where it is.

```js
import { load } from "libpandoc";
import { pandoc } from "libpandoc-wasm"; // a URL: nothing is fetched until a conversion needs it

const lib = await load({ pandoc });
```

GPL-2.0-or-later, as pandoc; the notices of what is in it are in `THIRD-PARTY-NOTICES.txt`.
