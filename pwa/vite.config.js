import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';

// `vite build` (défaut)        → version WEB : base '/', PWA activée (parents + équipe)
// `vite build --mode capacitor` → version APP native : base './', PWA désactivée
export default defineConfig(({ mode }) => {
  const isCapacitor = mode === 'capacitor';
  return {
    base: isCapacitor ? './' : '/',
    plugins: [
      vue(),
      !isCapacitor && VitePWA({
        registerType: 'autoUpdate',
        manifest: {
          name: 'Bruchési Photos',
          short_name: 'Bruchési',
          description: 'Photos de votre enfant au camp Bruchési',
          lang: 'fr',
          theme_color: '#14233A',
          background_color: '#F4EDE0',
          display: 'standalone',
          orientation: 'portrait',
          scope: '/',
          start_url: '/',
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          importScripts: ['/push-sw.js'],
          // Pas de runtimeCaching sur /api : la galerie (noms d'enfants) ne doit
          // JAMAIS rester dans le cache du service worker après déconnexion.
        },
      }),
    ].filter(Boolean),
    server: { proxy: { '/api': 'http://localhost:3000' } },
  };
});
