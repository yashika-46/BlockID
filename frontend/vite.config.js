import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'

// The backend (npm run backend, port 4000) serves /api and /ipfs. Going through this proxy
// keeps the app and the API on one origin, so the SameSite=Strict session cookie works.
const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:4000'
const publicDir = path.resolve(__dirname, 'public')

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      '/api': { target: BACKEND, changeOrigin: false },
      '/ipfs': {
        target: BACKEND,
        changeOrigin: false,
        // Metadata written by seed.js into public/ipfs is served directly, so it shows even
        // when the backend is not running.
        bypass(req) {
          const file = path.join(publicDir, decodeURIComponent(req.url.split('?')[0]))
          if (file.startsWith(publicDir) && fs.existsSync(file)) return req.url
        },
      },
    },
  },
})
