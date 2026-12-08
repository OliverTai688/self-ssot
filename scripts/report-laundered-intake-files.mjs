/**
 * 只讀盤點：收件照片的上傳者 ≠ 收件交件人的列（第 26 輪補缺 26e 安全修正的事後清查）。
 *
 * 26e 之前，成員把收件照片換成任何 `operating/` 開頭的 key 伺服器都收（applyIntakeItem 只檢查前綴），
 * 負責人歸帳時那張照片又會原樣變成交易憑證。26e 起成員只能放自己上傳的照片；這支找出修正前留下來、
 * 「照片是別人上傳的」收件，讓負責人逐筆判斷。
 *
 * 判定：收件（未刪除）的 file.objectKey 對到資產表（未刪除）那一列，而且
 *   資產的上傳者（author_key）≠ 收件交件人（actor_key），上傳者也不是負責人（yz）。
 *   負責人替成員換照片（上傳者＝yz）是正常操作，不列。
 *
 * 輸出：每列只有 收件 id、建立日期、交件人代號、照片上傳者代號。不印檔名、金額、key，不寫入任何東西
 * （整段在 READ ONLY 交易裡執行）。
 *
 * 用法（只在拋棄式庫或經 Owner 同意的環境執行；不要拿正式庫試）：
 *   node scripts/report-laundered-intake-files.mjs --url postgresql://postgres@127.0.0.1:5546/<拋棄式庫> [--include-deleted]
 *
 * 一定要明確給 --url：不讀 DATABASE_URL，避免在設了正式環境變數的殼裡誤跑。
 * 結束碼：0 沒有找到、1 找到（列在 stdout）、2 參數或連線錯誤。
 */
import pg from "pg"

const argv = process.argv.slice(2)
const at = argv.indexOf("--url")
const url = at >= 0 ? argv[at + 1] : ""
const includeDeleted = argv.includes("--include-deleted")
if (!url || url.startsWith("--")) {
  console.error("用法：node scripts/report-laundered-intake-files.mjs --url <postgres 連線字串> [--include-deleted]")
  process.exit(2)
}

const client = new pg.Client({ connectionString: url })
try {
  await client.connect()
  await client.query("BEGIN READ ONLY")
  const { rows } = await client.query(
    `select i.id::text as id,
            to_char(i.created_at, 'YYYY-MM-DD') as day,
            coalesce(i.actor_key, '') as filer,
            coalesce(a.author_key, '') as uploader,
            (i.deleted_at is not null) as deleted
       from operating_intake_items i
       join operating_assets a
         on a.workspace_id = i.workspace_id
        and a.object_key = i.file->>'objectKey'
        and a.deleted_at is null
      where (${includeDeleted ? "true" : "i.deleted_at is null"})
        and a.author_key is distinct from i.actor_key
        and a.author_key is distinct from 'yz'
      order by i.created_at`,
  )
  await client.query("ROLLBACK")
  if (!rows.length) {
    console.log("沒有找到：收件照片都是交件人自己或負責人上傳的。")
  } else {
    console.log(`找到 ${rows.length} 筆（收件 id｜建立日期｜交件人｜照片上傳者${includeDeleted ? "｜已刪除" : ""}）：`)
    for (const r of rows) console.log(`${r.id}\t${r.day}\t${r.filer}\t${r.uploader}${includeDeleted ? `\t${r.deleted ? "是" : ""}` : ""}`)
    process.exitCode = 1
  }
} catch (error) {
  console.error("盤點失敗：", error instanceof Error ? error.message : String(error))
  process.exitCode = 2
} finally {
  await client.end().catch(() => {})
}
