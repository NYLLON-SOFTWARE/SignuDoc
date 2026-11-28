// What "@signudoc/harfbuzz-subset-module" resolves to in every build except
// the Cloudflare Workers one (see next.config.ts). Importing the .wasm file
// itself in a Node build would make Turbopack's WebAssembly loader trace the
// whole project into each function; Node reads the file from disk instead.
const harfbuzzSubsetModule: WebAssembly.Module | null = null;

export default harfbuzzSubsetModule;
