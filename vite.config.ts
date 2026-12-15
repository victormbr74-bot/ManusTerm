/// <reference types="node" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFile } from 'node:fs/promises';

export default defineConfig({
  plugins: [react(), {
    name: 'pcre2-notice',
    async generateBundle() {
      const source = await readFile(new URL('./node_modules/pcre2-wasm/NOTICE', import.meta.url), 'utf8');
      this.emitFile({ type: 'asset', fileName: 'NOTICE-pcre2.txt', source });
    },
  }],
  build: { license: { fileName: 'LICENSES-frontend.md' } },
  clearScreen: false,
  server: { host: '127.0.0.1', port: 1420, strictPort: true },
});
