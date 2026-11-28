// What "@signudoc/harfbuzz-subset-module" resolves to in the Cloudflare
// Workers build (SIGNUDOC_DEPLOY_TARGET=cloudflare, see next.config.ts).
// Workers may not compile WebAssembly from bytes at run time, so the module
// is compiled with the Worker: OpenNext turns this import into a static one.
import harfbuzzSubsetModule from "../../../../node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm?module";

export default harfbuzzSubsetModule;
