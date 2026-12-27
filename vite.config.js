import { defineConfig } from 'vite';

export default defineConfig({
  root: 'client',
  build: { outDir: '../dist', emptyOutDir: true, assetsDir: 'build', target: 'es2022', chunkSizeWarningLimit: 900 },
});
