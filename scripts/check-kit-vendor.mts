/**
 * 共用套件同步檢查（RES-046 ECO-3）：src/vendor/yz-kit 是從 yz-ecosystem-kit 同步來的，不能手改。
 *
 *   pnpm ops:kit-vendor:check
 *
 *   K1  VERSION.json 記了 kit 的 commit
 *   K2  每個記錄的檔案都在，sha256 對得上（手改過就失敗）
 *   K3  vendor 裡沒有 VERSION.json 沒記的檔（沒經過同步放進來的）
 *   K4  src 底下沒有人用相對路徑直接匯入 vendor（一律走 @yz-kit/<套件>，之後才能換成 registry）
 *
 * 要改共用套件：改 kit、commit，再在 kit 跑 `node scripts/sync-into.mjs <這個 repo>`。
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(new URL('..', import.meta.url).pathname)
const vendor = path.join(root, 'src', 'vendor', 'yz-kit')
const results: [string, string, string][] = []
const ok = (name: string, cond: boolean, extra = '') => results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : extra])

const version = JSON.parse(fs.readFileSync(path.join(vendor, 'VERSION.json'), 'utf8')) as { commit?: string; files?: Record<string, string> }
ok('K1 VERSION.json 記了 kit 的 commit', /^[0-9a-f]{40}$/.test(version.commit ?? ''), String(version.commit))

const files = version.files ?? {}
const bad: string[] = []
for (const [rel, sha] of Object.entries(files)) {
  const p = path.join(vendor, rel)
  if (!fs.existsSync(p)) { bad.push(`${rel} 不見了`); continue }
  const actual = createHash('sha256').update(fs.readFileSync(p)).digest('hex')
  if (actual !== sha) bad.push(`${rel} 被改過`)
}
ok('K2 同步來的檔案都在、沒被手改', Object.keys(files).length > 0 && bad.length === 0, bad.join('；') + '（改 kit 再同步，不要直接改 vendor）')

const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
const extra = walk(vendor).map((p) => path.relative(vendor, p)).filter((rel) => rel !== 'VERSION.json' && !(rel in files))
ok('K3 vendor 裡沒有沒經過同步的檔', extra.length === 0, extra.join('、'))

const offenders: string[] = []
for (const p of walk(path.join(root, 'src'))) {
  if (!/\.(ts|tsx|js|mjs|mts)$/.test(p) || p.startsWith(vendor)) continue
  const text = fs.readFileSync(p, 'utf8')
  if (/from ["'][^"']*vendor\/yz-kit/.test(text) || /from ["']@\/vendor\/yz-kit/.test(text)) offenders.push(path.relative(root, p))
}
ok('K4 一律用 @yz-kit/<套件> 匯入', offenders.length === 0, offenders.join('、'))

for (const [s, n, e] of results) console.log(`${s}  ${n}${e ? '  — ' + e : ''}`)
console.log(`\nkit ${String(version.commit).slice(0, 12)} · ${Object.keys(files).length} 個檔`)
const failed = results.filter(([s]) => s === 'FAIL').length
console.log(`${results.length - failed}/${results.length} PASS`)
process.exit(failed ? 1 : 0)
