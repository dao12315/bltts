import { defineConfig } from 'vite';

export default defineConfig({
  root: 'demo',
  base: './',
  publicDir: false,
  plugins: [{
    name: 'native-only-entry',
    transformIndexHtml(html) {
      return html.replace(/^[ \t]*<a class="legacy"[^>]*>.*?<\/a>\r?\n/m, '');
    },
  }],
  build: {
    target: 'es2022',
    outDir: '../dist-native',
    // This output sits beside dist and is dedicated to the standalone build.
    emptyOutDir: true,
  },
  preview: { host: '127.0.0.1', port: 4174, strictPort: true },
});
