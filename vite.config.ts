import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
  build: { sourcemap: false },
  resolve: { alias: { 'jsr:@supabase/supabase-js@2': '@supabase/supabase-js' } }, // lets tests load the edge functions
  test: { environment: 'jsdom', globals: true, include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'supabase/functions/**/*.test.ts'] },
})
