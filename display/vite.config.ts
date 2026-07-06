import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nodePolyfills } from 'vite-plugin-node-polyfills'

export default defineConfig({
  base: '/display/',
  plugins: [
    react(),
    tailwindcss(),
    nodePolyfills({
      include: ['buffer', 'events', 'util', 'stream', 'process'],
      globals: {
        Buffer: true,
        global: true,
        process: true,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': '/src',
    },
  },
  server: {
    // Listen on all interfaces so the dev server is reachable via LAN / Tailscale IP.
    host: true,
    port: 3403,
    strictPort: true,
    proxy: {
      '/api': 'http://localhost:3401',
      '/storage': 'http://localhost:3401',
      '/demo-media': 'http://localhost:3401',
      // Short device URL: proxy /d/:slug to the server so it injects the
      // deviceId+apiKey, then its root-relative 302 lands back here on the dev
      // server (live source). Regex-scoped so it doesn't also catch /display/.
      '^/d/': 'http://localhost:3401',
      '/ws': {
        target: 'ws://localhost:3401',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
    minify: 'terser',
    terserOptions: {
      ecma: 2020,
    },
  },
})
