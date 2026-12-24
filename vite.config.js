import { defineConfig } from 'vite';

// Bundles viewer/src/ into the single module viewer/viewer.js.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'viewer',
    emptyOutDir: false,
    target: 'es2022',
    modulePreload: false,
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      input: 'viewer/src/viewer.js',
      preserveEntrySignatures: 'strict',
      output: { entryFileNames: 'viewer.js', inlineDynamicImports: true },
    },
  },
});
