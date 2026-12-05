import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Local preview only: proxy /api to the local backend instead of Render.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // history isn't deployed yet: serve it from the local backend, everything else live
      '/api/ferries/history': {
        target: 'http://127.0.0.1:8000',
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      '/api': {
        target: 'https://bc-ferry-data-platform.onrender.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})
