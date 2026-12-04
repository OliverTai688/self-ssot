/**
 * 同一天兩個分頁／裝置的日誌合併（SSOT-6）：本地未送出時，伺服器上本地沒有的區塊要被補進來。
 * 直接從 operating-persistence.source.js 取出 opUnionJournalDay 執行，不需要瀏覽器。
 */
import fs from "node:fs"

const src = fs.readFileSync("src/components/yuanzhan/v5/operating-persistence.source.js", "utf8")
const start = src.indexOf("function opUnionJournalDay(")
const end = src.indexOf("\n}\n", start) + 2
type Day = { blocks: { id: string; text: string }[] }
type Union = (local: unknown, remote: unknown) => Day
const union = new Function(`${src.slice(start, end)}; return opUnionJournalDay;`)() as Union

let failures = 0
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}`)
  if (!ok) { failures += 1; console.log("      " + JSON.stringify(detail)) }
}
function b(id: string, text: string) {
  return { id, t: "p", ind: 0, text }
}

{
  const local = { title: "d", blocks: [b("a", "A"), b("c", "C 本地正在打")] }
  const remote = { title: "d", blocks: [b("a", "A"), b("b", "B 手機寫的"), b("c", "C")] }
  const blocks = local.blocks
  union(local, remote)
  check("另一台裝置新增的段落被補進來", local.blocks.map((x) => x.id).join() === "a,b,c", local.blocks)
  check("同一個區塊以本地為準", local.blocks[2].text === "C 本地正在打", local.blocks[2])
  check("就地修改，編輯器的參照不變", local.blocks === blocks)
}
{
  const local = { title: "d", blocks: [b("x", "X")] }
  const remote = { title: "d", blocks: [b("r1", "R1"), b("r2", "R2")] }
  union(local, remote)
  check("沒有共同區塊時，伺服器的段落依原順序放在最前面", local.blocks.map((x) => x.id).join() === "r1,r2,x", local.blocks)
}
{
  const local = { title: "d", blocks: [b("a", "A"), b("gone", "本地還在")] }
  const remote = { title: "d", blocks: [b("a", "A")] }
  union(local, remote)
  check("伺服器刪掉、本地還在的段落留著", local.blocks.some((x) => x.id === "gone"))
}
{
  const local = { title: "d", blocks: [b("a", "A")] }
  check("對方不是日誌形狀時不動", union(local, { nope: 1 }) === local && local.blocks.length === 1)
}

console.log(failures ? `\n${failures} failing` : "journal union merge: all checks passed")
process.exit(failures ? 1 : 0)
