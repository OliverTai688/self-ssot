/**
 * 外部帳號連結契約的純檢查（RES-040 §5 · EXTID-001）。
 *
 *   pnpm ops:external-identity:check
 *
 * 不連資料庫、不連 Supabase。重點是 Owner 的決定：外部帳號只能連結、不能註冊。
 */
import {
  buildExternalAccountRows,
  decideExternalCallback,
  displayNameFromIdentityData,
  externalIdentitiesOnUser,
  externalProviderFromSupabase,
  hasPrimaryIdentity,
  parseEnabledExternalProviders,
  parseExternalProvider,
  type AuthIdentityLike,
} from '../src/lib/auth/external-identity-contract'

const results: [string, string, string][] = []
const ok = (name: string, cond: unknown, extra?: unknown) =>
  results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : JSON.stringify(extra ?? '')])

const email: AuthIdentityLike = { id: 'u-email', identity_id: 'i-email', provider: 'email', identity_data: { email: 'a@example.com' } }
const google: AuthIdentityLike = { id: 'g-1', identity_id: 'i-google', provider: 'google', identity_data: {} }
const discord: AuthIdentityLike = { id: '81234', identity_id: '11111111-1111-1111-1111-111111111111', provider: 'discord', identity_data: { global_name: '小明', user_name: 'ming' } }
const line: AuthIdentityLike = { id: 'U0abc', identity_id: '22222222-2222-2222-2222-222222222222', provider: 'custom:line', identity_data: { name: 'LINE 小明' } }
const telegram: AuthIdentityLike = { id: '99887766', provider: 'custom:telegram', identity_data: { preferred_username: 'ming_tg' } }

/* ── 1. 解析 ─────────────────────────────────────────────── */
ok('網址參數只認三個平台', parseExternalProvider('Discord') === 'discord' && parseExternalProvider(' line ') === 'line' && parseExternalProvider('google') === null && parseExternalProvider('custom:line') === null && parseExternalProvider(null) === null)
ok('Supabase provider 對應', externalProviderFromSupabase('discord') === 'discord' && externalProviderFromSupabase('custom:line') === 'line' && externalProviderFromSupabase('custom:telegram') === 'telegram' && externalProviderFromSupabase('line') === null && externalProviderFromSupabase('google') === null)
ok('環境變數沒設＝全部關閉', parseEnabledExternalProviders(undefined).length === 0 && parseEnabledExternalProviders('').length === 0)
ok('環境變數去重、忽略不認得的、固定順序', JSON.stringify(parseEnabledExternalProviders('telegram, DISCORD,foo,discord')) === JSON.stringify(['discord', 'telegram']))
ok('顯示名稱依序取、截到 60 字', displayNameFromIdentityData({ user_name: 'x', global_name: '小明' }) === '小明' && displayNameFromIdentityData({ name: 'a'.repeat(80) })!.length === 60 && displayNameFromIdentityData({ name: '  ' }) === null && displayNameFromIdentityData(null) === null)
const onUser = externalIdentitiesOnUser([email, discord, line, telegram, google])
ok('只挑出外部帳號', JSON.stringify(onUser.map((e) => e.provider)) === JSON.stringify(['discord', 'line', 'telegram']), onUser)
ok('帶上 Supabase identity uuid（解除連結要用）', onUser[0].authIdentityId === discord.identity_id && onUser[2].authIdentityId === null)
ok('Email 或 Google 算主要登入方式', hasPrimaryIdentity([email, discord]) && hasPrimaryIdentity([google]) && !hasPrimaryIdentity([discord, line]) && !hasPrimaryIdentity([]))

/* ── 2. callback：連結 ───────────────────────────────────── */
{
  const d = decideExternalCallback({ linkProvider: 'discord', viaProvider: null, identities: [email, discord], hasProfile: true, recorded: [] })
  ok('連結：使用者身上有那個 identity → 記下來', d.kind === 'record_link' && d.identity.subject === '81234', d)
  const f = decideExternalCallback({ linkProvider: 'line', viaProvider: null, identities: [email, discord], hasProfile: true, recorded: [] })
  ok('連結：Supabase 沒把 identity 掛上（沒開手動連結）→ 失敗，不亂記', f.kind === 'link_failed', f)
}

/* ── 3. callback：外部帳號登入（Owner 決定：只能連結、不能註冊）── */
{
  const linked = decideExternalCallback({ linkProvider: null, viaProvider: 'discord', identities: [email, discord], hasProfile: true, recorded: [{ provider: 'discord', subject: '81234' }] })
  ok('已連結、同一個平台帳號 → 放行', linked.kind === 'continue', linked)
  const notRecorded = decideExternalCallback({ linkProvider: null, viaProvider: 'discord', identities: [email, discord], hasProfile: true, recorded: [] })
  ok('Supabase 依同 email 自動掛上、但本人沒確認 → 拒絕', notRecorded.kind === 'refuse' && notRecorded.reason === 'external_not_linked', notRecorded)
  const otherSubject = decideExternalCallback({ linkProvider: null, viaProvider: 'discord', identities: [email, { ...discord, id: '55555' }], hasProfile: true, recorded: [{ provider: 'discord', subject: '81234' }] })
  ok('記錄的是另一個 Discord 帳號 → 拒絕', otherSubject.kind === 'refuse', otherSubject)
  const newUser = decideExternalCallback({ linkProvider: null, viaProvider: 'line', identities: [line], hasProfile: false, recorded: [] })
  ok('外部登入建出新的 Supabase 使用者（沒有 Profile）→ 拒絕', newUser.kind === 'refuse' && newUser.reason === 'external_profile_missing', newUser)
  const unlinked = decideExternalCallback({ linkProvider: null, viaProvider: 'telegram', identities: [email, telegram], hasProfile: true, recorded: [{ provider: 'discord', subject: '81234' }] })
  ok('只連了 Discord，拿 Telegram 登入 → 拒絕', unlinked.kind === 'refuse', unlinked)
}

/* ── 4. callback：原本的流程（Email magic link、Google）不受影響 ── */
{
  const plain = decideExternalCallback({ linkProvider: null, viaProvider: null, identities: [email], hasProfile: true, recorded: [] })
  ok('只有 Email → 照舊', plain.kind === 'continue', plain)
  const g = decideExternalCallback({ linkProvider: null, viaProvider: null, identities: [google, discord], hasProfile: true, recorded: [] })
  ok('有 Google 也有 Discord，走 Google 流程 → 照舊（不因為有外部帳號就擋）', g.kind === 'continue', g)
  const sneaky = decideExternalCallback({ linkProvider: null, viaProvider: null, identities: [discord], hasProfile: false, recorded: [] })
  ok('繞過 via 參數、只有外部帳號的新使用者 → 拒絕（不走 email 綁 Profile 那條路）', sneaky.kind === 'refuse', sneaky)
  const sneakyWithProfile = decideExternalCallback({ linkProvider: null, viaProvider: null, identities: [line], hasProfile: true, recorded: [{ provider: 'line', subject: 'U0abc' }] })
  ok('只有外部帳號的使用者就算有 Profile 也要走 via → 拒絕', sneakyWithProfile.kind === 'refuse', sneakyWithProfile)
}

/* ── 5. 設定頁的狀態 ─────────────────────────────────────── */
{
  const at = new Date('2026-12-04T02:00:00Z')
  const rows = buildExternalAccountRows({
    enabled: ['discord', 'line'],
    onUser: externalIdentitiesOnUser([email, discord, line]),
    recorded: [{ provider: 'discord', subject: '81234', displayName: '小明', linkedAt: at }],
  })
  const byId = Object.fromEntries(rows.map((r) => [r.provider, r]))
  ok('三個平台各一列、固定順序', rows.map((r) => r.provider).join() === 'discord,line,telegram')
  ok('Discord：已連結、帶日期', byId.discord.state === 'linked' && byId.discord.linkedAt === at.toISOString() && byId.discord.displayName === '小明', byId.discord)
  ok('LINE：Supabase 有、我們沒記 → 待確認', byId.line.state === 'pending' && byId.line.linkedAt === null, byId.line)
  ok('Telegram：沒開 → none 且 enabled=false', byId.telegram.state === 'none' && !byId.telegram.enabled, byId.telegram)
  ok('畫面資料不含平台 userId', !JSON.stringify(rows).includes('81234') && !JSON.stringify(rows).includes('U0abc'))
  const gone = buildExternalAccountRows({ enabled: ['discord'], onUser: [], recorded: [{ provider: 'discord', subject: '81234', displayName: '小明', linkedAt: at }] })
  ok('Supabase 上已經沒有（在別處解除）→ 當作沒連結', gone[0].state === 'none', gone[0])
}

const failed = results.filter((r) => r[0] === 'FAIL')
for (const [status, name, extra] of results) console.log(`${status}  ${name}${extra ? `  ${extra}` : ''}`)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exit(1)
