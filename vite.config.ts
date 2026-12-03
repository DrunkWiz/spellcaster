import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * MediaPipe Tasks ships a usage-metrics sender that POSTs to a Google endpoint.
 * Spellcaster makes no network requests, so the endpoint is replaced with an
 * inert data: URL at build time. shell/netguard.ts and the manifest CSP
 * (connect-src 'self') block it as well, in case a future MediaPipe version
 * changes the URL. scripts/check-dist.mjs fails the build if any remote URL
 * remains in the output.
 */
function stripMediapipeMetrics(): Plugin {
  return {
    name: 'spellcaster:strip-mediapipe-metrics',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('@mediapipe/tasks-vision')) return null;
      const out = code.replace(/https:\/\/odml\.pa\.googleapis\.com\/v1\/log/g, 'data:,spellcaster-metrics-disabled');
      return out === code ? null : { code: out, map: null };
    },
  };
}

// Builds the extension into dist/ for "Load unpacked".
// Inputs: the console page and the service worker. public/ (manifest, icons,
// MediaPipe WASM and model) is copied verbatim.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [stripMediapipeMetrics()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome121',
    sourcemap: mode === 'development',
    minify: mode !== 'development',
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        console: resolve(import.meta.dirname, 'console.html'),
        background: resolve(import.meta.dirname, 'src/background.ts'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
      },
    },
  },
}));
