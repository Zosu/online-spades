/**
 * @file Building the site, the development server, and the unit tests.
 *
 * Vite and Vitest both read this file. The browser tests have their own, `playwright.config.ts`.
 */

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

/** The game server that `npm run dev` passes requests on to. Start it with `npm run server`. */
const server = 'http://127.0.0.1:3000'

export default defineConfig(({ command, mode }) => {
  // Lets open pages notice that a newer version has been installed.
  const buildId = mode === 'test' ? 'test' : command === 'build' ? Date.now().toString(36) : 'dev'
  return {
    plugins: [
      react(),
      {
        name: 'build-id',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'build-id.txt', source: buildId })
        },
      },
    ],
    define: { __BUILD_ID__: JSON.stringify(buildId) },
    server: { proxy: { // The object form keeps the Host header, which the server compares with Origin.
      '/api': { target: server }, '/ws': { target: server, ws: true } } },
    test: { include: ['test/**/*.test.{ts,tsx}'], setupFiles: ['test/setup.ts'] },
  }
})
