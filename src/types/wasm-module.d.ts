// A .wasm file imported with ?module is compiled by the bundler and arrives
// as a WebAssembly.Module (Turbopack, and the OpenNext Cloudflare build).
declare module "*.wasm?module" {
  const wasmModule: WebAssembly.Module;
  export default wasmModule;
}

// Aliased in next.config.ts: the compiled harfbuzz-subset.wasm in the
// Cloudflare Workers build, null in any other.
declare module "@signudoc/harfbuzz-subset-module" {
  const wasmModule: WebAssembly.Module | null;
  export default wasmModule;
}
