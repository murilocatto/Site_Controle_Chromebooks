import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { loadEnv, type Plugin } from 'vite';
import { createKioskDatabase } from './server/database';
import { createWorkspaceHandler } from './server/http';

function kioskApi(mode: string): Plugin {
  const connect = createKioskDatabase(loadEnv(mode, process.cwd(), ['SUPABASE_', 'KIOSK_']));
  return {
    name: 'kiosk-api',
    configureServer(server) {
      server.middlewares.use(createWorkspaceHandler(server.config.server.port ?? 5173, connect));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createWorkspaceHandler(server.config.preview.port ?? 4173, connect));
    },
  };
}

export default defineConfig(({ mode }) => ({
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('\\react\\')) {
            return 'vendor-react';
          }
          if (id.includes('jspdf') || id.includes('html2canvas') || id.includes('canvg')) {
            return 'vendor-pdf';
          }
          if (id.includes('write-excel-file')) {
            return 'vendor-excel';
          }
          if (id.includes('html5-qrcode')) {
            return 'vendor-scanner';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    pool: 'threads',
    maxWorkers: 2,
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts', 'tests/unit/**/*.test.{ts,tsx}'],
    exclude: ['tests/e2e/**', 'node_modules/**', 'dist/**'],
  },
  plugins: [
    kioskApi(mode),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-192.svg', 'icon-512.svg', 'apple-touch-icon.svg'],
      manifest: {
        name: 'Anglo ChromeControl - Setor de TI',
        short_name: 'Anglo TI',
        description:
          'Controle de Chromebooks e carregadores — Anglo Pinda · Colégio Emílio Ribas Educação Bilíngue',
        theme_color: '#0A0A0A',
        background_color: '#FFFFFF',
        display: 'standalone',
        orientation: 'portrait-primary',
        lang: 'pt-BR',
        start_url: '/',
        icons: [
          {
            src: '/icon-192.svg',
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: '/icon-512.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: '/icon-512.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        mode: 'development',
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
}));
