import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
  build: {
    sourcemap: false,
    // heic2any is intentionally lazy-loaded only for iPhone HEIC conversions (~1.35 MB).
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/heic2any')) return 'heic2any'
        },
      },
    },
  },
  resolve: { alias: { 'jsr:@supabase/supabase-js@2': '@supabase/supabase-js' } }, // lets tests load the edge functions
  test: { environment: 'jsdom', globals: true, include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'supabase/functions/**/*.test.ts'] },
})
