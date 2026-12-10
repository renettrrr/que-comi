import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      // Apagado en dev: el SW cacheaba el index.html viejo y ocultaba los cambios
      devOptions: { enabled: false },
      includeAssets: ['icon.svg'],
      manifest: {
        name: '¿Qué comí?',
        short_name: 'Qué comí',
        description: 'Registra lo que comes y ve tus macros del día',
        lang: 'es',
        theme_color: '#1f7a4d',
        background_color: '#f6f5f1',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }
        ]
      }
    })
  ]
});
