import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { defineConfig, type Plugin } from 'vitest/config'
import react from '@vitejs/plugin-react'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkFiles(full))
    else out.push(full)
  }
  return out
}

/**
 * Generates dist/precache-manifest.json at build time so public/sw.js can precache
 * the real app JS, CSS, font, and icon shell for true offline cold starts.
 * Strictly excludes the large lazy-loaded heic2any chunk and any source maps.
 */
function olcPrecacheManifest(): Plugin {
  let outDir = 'dist'
  return {
    name: 'olc-precache-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    writeBundle() {
      const assetsSet = new Set<string>(['./', './index.html', './manifest.webmanifest'])
      for (const file of walkFiles(outDir)) {
        const rel = relative(outDir, file).replace(/\\/g, '/')
        if (rel === 'precache-manifest.json' || rel.endsWith('.map')) continue
        if (/heic2any/i.test(rel)) continue
        if (rel.startsWith('icons/') || (rel.startsWith('assets/') && /\.(js|css|woff2?|svg|png|webp)$/i.test(rel))) {
          assetsSet.add(`./${rel}`)
        }
      }
      const entryScripts: string[] = []
      const indexHtmlPath = join(outDir, 'index.html')
      if (existsSync(indexHtmlPath)) {
        const html = readFileSync(indexHtmlPath, 'utf8')
        const scriptRe = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi
        let m: RegExpExecArray | null
        while ((m = scriptRe.exec(html)) !== null) {
          const raw = m[1].trim()
          if (/^https?:\/\//i.test(raw) || raw.startsWith('//')) continue
          const idx = raw.indexOf('assets/')
          const norm = idx >= 0 ? `./${raw.slice(idx)}` : raw.startsWith('./') ? raw : `./${raw.replace(/^\/+/, '')}`
          if (!/heic2any/i.test(norm) && !entryScripts.includes(norm)) {
            entryScripts.push(norm)
            assetsSet.add(norm)
          }
        }
      }
      const manifest = {
        version: pkg.version,
        assets: Array.from(assetsSet).sort(),
        entryScripts,
      }
      writeFileSync(join(outDir, 'precache-manifest.json'), JSON.stringify(manifest, null, 2))
    },
  }
}

export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react(), olcPrecacheManifest()],
  build: {
    sourcemap: false,
    // heic2any is intentionally lazy-loaded only for iPhone HEIC conversions (~1.35 MB).
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/heic2any')) return 'heic2any'
          if (id.includes('node_modules/react-dom') || id.includes('node_modules/react-router') || id.includes('node_modules/react/')) return 'react-vendor'
          if (id.includes('node_modules/@supabase/')) return 'supabase'
        },
      },
    },
  },
  resolve: { alias: { 'jsr:@supabase/supabase-js@2': '@supabase/supabase-js' } }, // lets tests load the edge functions
  test: { environment: 'jsdom', globals: true, include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'supabase/functions/**/*.test.ts'] },
})
