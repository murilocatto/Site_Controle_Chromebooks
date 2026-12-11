import { defineConfig } from 'vite';

// Empacota a função da Vercel num único .mjs com as dependências dentro, para não depender
// da resolução de imports ESM sem extensão no runtime da Vercel.
export default defineConfig({
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: 'server/vercel.ts',
    outDir: '.vercel/output/functions/api/workspace.func',
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'index.mjs', format: 'es' } },
  },
});
