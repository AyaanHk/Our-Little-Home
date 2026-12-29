/* global process, Buffer, console */
// Zero-dependency release ZIP builder for Our Little Home (M2).
// Excludes private/local files (.env*, *.personal.*, _test_tools/, docs/, Notes and markdowns/, dist/, node_modules/, .git/, *.zip)
// WITHOUT deleting or modifying any local files.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const ROOT = process.cwd()
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const version = String(pkg.version || '0.0.0')

const outArg = process.argv[2]
const outPath = path.resolve(ROOT, outArg || `our-little-home-v${version}.zip`)

const EXCLUDED_DIRS = new Set(['.git', 'node_modules', 'dist', '_test_tools', '.vite', '.cache', 'docs', 'Notes and markdowns'])

function isExcludedRel(relPosix) {
  const parts = relPosix.split('/')
  const base = parts[parts.length - 1]
  for (const part of parts.slice(0, -1)) {
    if (EXCLUDED_DIRS.has(part)) return true
  }
  if (base === '.env' || base.startsWith('.env.')) {
    if (base !== '.env.example') return true
  }
  if (base.includes('.personal.')) return true
  if (base.endsWith('.zip')) return true
  return false
}

function collectFiles(dir, prefix = '') {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  const out = []
  for (const ent of entries) {
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) {
      if (EXCLUDED_DIRS.has(ent.name)) continue
      out.push(...collectFiles(full, rel))
    } else if (ent.isFile()) {
      if (isExcludedRel(rel)) continue
      out.push({ rel, full })
    }
  }
  return out
}

const CRC_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[i] = c >>> 0
}
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function dosDateTime(date) {
  const y = Math.max(1980, date.getFullYear()) - 1980
  const m = date.getMonth() + 1
  const d = date.getDate()
  const hh = date.getHours()
  const mm = date.getMinutes()
  const ss = Math.floor(date.getSeconds() / 2)
  return { dosDate: (y << 9) | (m << 5) | d, dosTime: (hh << 11) | (mm << 5) | ss }
}

const files = collectFiles(ROOT)
const localParts = []
const centralParts = []
let offset = 0

for (const f of files) {
  const raw = fs.readFileSync(f.full)
  const stat = fs.statSync(f.full)
  const { dosDate, dosTime } = dosDateTime(stat.mtime)
  const nameBuf = Buffer.from(f.rel, 'utf8')
  const crc = crc32(raw)
  const deflated = zlib.deflateRawSync(raw, { level: 9 })
  const useDeflate = deflated.length < raw.length
  const payload = useDeflate ? deflated : raw
  const method = useDeflate ? 8 : 0

  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(0x0800, 6)
  local.writeUInt16LE(method, 8)
  local.writeUInt16LE(dosTime, 10)
  local.writeUInt16LE(dosDate, 12)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(payload.length, 18)
  local.writeUInt32LE(raw.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  local.writeUInt16LE(0, 28)

  localParts.push(local, nameBuf, payload)

  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(0x0800, 8)
  central.writeUInt16LE(method, 10)
  central.writeUInt16LE(dosTime, 12)
  central.writeUInt16LE(dosDate, 14)
  central.writeUInt32LE(crc, 16)
  central.writeUInt32LE(payload.length, 20)
  central.writeUInt32LE(raw.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  central.writeUInt16LE(0, 30)
  central.writeUInt16LE(0, 32)
  central.writeUInt16LE(0, 34)
  central.writeUInt16LE(0, 36)
  central.writeUInt32LE(0, 38)
  central.writeUInt32LE(offset, 42)

  centralParts.push(central, nameBuf)
  offset += local.length + nameBuf.length + payload.length
}

const centralSize = centralParts.reduce((s, b) => s + b.length, 0)
const eocd = Buffer.alloc(22)
eocd.writeUInt32LE(0x06054b50, 0)
eocd.writeUInt16LE(0, 4)
eocd.writeUInt16LE(0, 6)
eocd.writeUInt16LE(files.length, 8)
eocd.writeUInt16LE(files.length, 10)
eocd.writeUInt32LE(centralSize, 12)
eocd.writeUInt32LE(offset, 16)
eocd.writeUInt16LE(0, 20)

fs.mkdirSync(path.dirname(outPath), { recursive: true })
const outBuf = Buffer.concat([...localParts, ...centralParts, eocd])
fs.writeFileSync(outPath, outBuf)

console.log(`Created ${outPath} (${files.length} files, ${(outBuf.length / 1024).toFixed(1)} KB)`)
