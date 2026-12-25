import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: { build: { rollupOptions: { input: 'src/main/index.ts', output: { format: 'es' } } } },
  // A sandboxed preload has to be CommonJS.
  preload: { build: { rollupOptions: { input: 'src/preload/index.ts', output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: { root: 'src/ui', plugins: [react()], build: { rollupOptions: { input: 'src/ui/index.html' }, assetsInlineLimit: 0 } },
});
