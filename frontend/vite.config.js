import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const isDev = mode === 'development';

  return {
    plugins: [
      react(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'service-worker.js',
        registerType: 'autoUpdate',
        injectRegister: 'auto',

        manifest: {
          id: '/',
          name: 'Juurnal — личный кабинет',
          short_name: 'Juurnal',
          description: 'Экосистема для детского центра',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          display_override: ['standalone'],
          orientation: 'portrait',
          lang: 'ru',
          dir: 'ltr',
          categories: ['education', 'productivity'],
          prefer_related_applications: false,
          background_color: '#FFFFFF',
          theme_color: '#2c3e50',
          icons: [
            { src: '/brand/brand-icon-full-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/brand/brand-icon-full-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/brand/brand-icon-full-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },

        includeAssets: ['favicon.ico', 'robots.txt'],

        injectManifest: {
          globPatterns: ['**/*.{js,css,html,webmanifest,woff2,webp}'],
          globIgnores: [
            'photo/**',
            'video/**',
            'icons/**',
            'brand/**',
            'downloads/**',
          ],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },

        devOptions: {
          enabled: isDev,
          type: 'module',
          navigateFallback: 'index.html',
        },
      }),
    ],

    // В проде — '/', в dev — как задано в env
    base: env.VITE_BASE_PATH || '/',

    css: {
      preprocessorOptions: {
        scss: {},
      },
    },

    server: isDev ? {
      port: 5173,
      proxy: {
        '/api': { target: 'http://localhost:5000', changeOrigin: true },
        '/socket.io': { target: 'http://localhost:5000', ws: true, changeOrigin: true },
      },
    } : undefined,
  };
});