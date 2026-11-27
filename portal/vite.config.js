import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon-192.png', 'icons/icon-512.png'],
      // En desarrollo el SW cacheaba CSS viejo; se habilita solo en build
      devOptions: {
        enabled: false
      },
      manifest: {
        name: 'Nuevo Amanecer · Mi consumo',
        short_name: 'Mi consumo',
        description: 'Consulta compras, gasto acumulado y reclamos de nómina',
        theme_color: '#00aeef',
        background_color: '#f3f5f7',
        display: 'standalone',
        // Preferencia móvil; en escritorio el navegador ignora y sigue usable
        orientation: 'any',
        start_url: '/',
        scope: '/',
        lang: 'es-MX',
        categories: ['finance', 'business'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
      workbox: {
        navigateFallback: '/index.html'
      }
    })
  ],
  server: {
    host: '127.0.0.1',
    port: 5174,
    proxy: {
      '/api': 'http://127.0.0.1:4000'
    }
  }
});
