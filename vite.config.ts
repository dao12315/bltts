import type { Plugin } from 'vite';
import { defineConfig } from 'vite';

/**
 * Ensures WebAssembly, Java Archive, and Audio MIME types are served cleanly
 * in both `vite dev` and `vite preview`.
 * Note: Cross-Origin-Embedder-Policy is intentionally omitted because CheerpJ
 * loads an internal cross-origin helper frame (c.html) from cjrtnc.leaningtech.com
 * which does not send COEP headers and would be blocked by COEP.
 */
function j2meRuntimeHeadersPlugin(): Plugin {
  const applyHeaders = (url: string | undefined, res: { setHeader: (k: string, v: string) => void }) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    if (!url) return;
    const cleanUrl = url.split('?')[0].toLowerCase();
    if (cleanUrl.startsWith('/runtime/libjs/') || cleanUrl === '/bolac109.jar') {
      // The game jar and JS graphics bridge change with mod updates: always revalidate.
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    } else if (cleanUrl.startsWith('/runtime/')) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    }
    if (cleanUrl.endsWith('.wasm')) {
      res.setHeader('Content-Type', 'application/wasm');
    } else if (cleanUrl.endsWith('.jar')) {
      res.setHeader('Content-Type', 'application/java-archive');
    } else if (cleanUrl.endsWith('.mp3')) {
      res.setHeader('Content-Type', 'audio/mpeg');
    }
  };

  return {
    name: 'j2me-runtime-headers',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        applyHeaders(req.url, res);
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        applyHeaders(req.url, res);
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [j2meRuntimeHeadersPlugin()],
  server: {
    port: 5173,
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: ['index.html', 'demo/index.html'],
    },
  },
});
