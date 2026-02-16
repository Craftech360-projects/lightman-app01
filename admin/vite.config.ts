import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3402,
    proxy: {
      '/api': 'http://localhost:3401',
      '/storage': 'http://localhost:3401',
      '/ws': {
        target: 'ws://localhost:3401',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
  },
})
