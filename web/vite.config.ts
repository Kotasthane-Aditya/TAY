import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import path from 'node:path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  server: { port: 5173 },
  build: {
    // No public source maps in production bundles.
    sourcemap: false,
    // Static files in public/ (icons, manifest, robots.txt) are copied to dist/ as-is.
    copyPublicDir: true,
    target: 'es2022',
  },
})
