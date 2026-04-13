import { defineConfig } from 'vite'
import { execSync } from 'child_process'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json' with { type: 'json' }

function getBuildMetadata(command: string, fallback: string) {
  try {
    const output = execSync(command, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    return output || fallback
  } catch {
    return fallback
  }
}

const gitHash = process.env.GIT_HASH ?? getBuildMetadata('git rev-parse --short HEAD', 'unknown')
const gitDate = process.env.BUILD_DATE ?? getBuildMetadata('git log -1 --format=%cd --date=short', new Date().toISOString().slice(0, 10))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __GIT_HASH__: JSON.stringify(gitHash),
    __BUILD_DATE__: JSON.stringify(gitDate),
  },
  server: {
    port: 3402,
    proxy: {
      '/api': 'http://localhost:3401',
      '/storage': 'http://localhost:3401',
      '/display': 'http://localhost:3401',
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
