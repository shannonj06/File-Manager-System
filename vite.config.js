import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'url'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Only read PORT from server/.env so the proxy target matches the Express server
  const env = loadEnv(mode, fileURLToPath(new URL('./server', import.meta.url)), 'PORT')
  const apiPort = env.PORT || 3000

  return {
    plugins: [react()],
    server: {
      proxy: {
        // Browser calls /api/... on the Vite origin; Vite forwards to Express
        '/api': {
          target: `http://localhost:${apiPort}`,
          changeOrigin: true,
        },
      },
    },
  }
})
