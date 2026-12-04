/**
 * 系統專案 ↔ 雲端資料夾的自動比對（RES-043 GD-2）。純函式，輸出的是「提案」，Owner 確認才生效。
 *
 * 三種線索，由強到弱：
 * 1. `0_工作區/NN. …` 的編號等於專案的 `legacyFolderNo`（PROJIMP-A 匯入時記下的）→ LEGACY_WORKSPACE；
 *    在 `封存的專案/` 底下 → ARCHIVE。編號會回收（09 同時是霽雲燕窩與禾境），所以同號再比名稱。
 * 2. 根目錄 `[ PROJECT … ] 名稱 - 負責人 N` 的資料夾，用名稱相似度比 → MAIN。
 * 3. 名稱含「共用」的資料夾，用名稱相似度比 → CLIENT_SHARED。
 *
 * 每個資料夾最多配給一個專案（分數最高的）；比不到的列成「雲端有、系統沒有」，給 Owner 決定要不要建專案。
 */

export type MatchFolder = { driveFolderId: string; parentId: string | null; name: string }
export type MatchProject = { id: string; name: string; clientName: string | null; legacyFolderNo: string | null; closed: boolean }
export type LinkRole = "MAIN" | "LEGACY_WORKSPACE" | "CLIENT_SHARED" | "ARCHIVE"
export type LinkProposal = { projectId: string; driveFolderId: string; role: LinkRole; score: number; reason: string }

export const NAME_MATCH_THRESHOLD = 0.3

/** 去掉標籤、編號、分級尾碼、標點與空白，只留可比的字。 */
export function normalizeName(name: string): string {
  return name
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/^\s*\d{1,2}\s*\.\s*/, "")
    .replace(/[-－]\s*\d\s*$/, "")
    .replace(/\s\d\s*$/, "")
    .replace(/[（(][^）)]*封存[^）)]*[）)]/g, " ")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}\d]+/gu, "")
}

function bigrams(text: string): Set<string> {
  const out = new Set<string>()
  const chars = [...text]
  if (chars.length === 1) out.add(chars[0])
  for (let i = 0; i < chars.length - 1; i += 1) out.add(chars[i] + chars[i + 1])
  return out
}

/**
 * 名稱相似度：雙字組（中文以兩個字為一組最有鑑別力）的 Dice 係數與重疊係數取平均。
 *
 * 只用 Dice 的話，「大考中心-報告生成器」對「大考中心 生涯興趣量表 AI 解釋系統」只有 0.26：
 * 資料夾名稱短、專案名稱長，共有的字被長的那邊稀釋。重疊係數（共有 ÷ 較短那邊）補上這一點；
 * 只用重疊係數又會讓兩三個字的短名稱太容易滿分，所以兩者平均。
 */
export function nameSimilarity(a: string, b: string): number {
  const x = bigrams(normalizeName(a))
  const y = bigrams(normalizeName(b))
  if (x.size === 0 || y.size === 0) return 0
  let shared = 0
  for (const gram of x) if (y.has(gram)) shared += 1
  const dice = (2 * shared) / (x.size + y.size)
  const overlap = shared / Math.min(x.size, y.size)
  return (dice + overlap) / 2
}

function projectScore(project: MatchProject, folderName: string): number {
  const byName = nameSimilarity(project.name, folderName)
  const withClient = project.clientName ? nameSimilarity(`${project.name} ${project.clientName}`, folderName) : 0
  return Math.max(byName, withClient)
}

function folderNo(name: string): string | null {
  const match = name.match(/^\s*(\d{1,2})\s*\./)
  return match ? match[1].padStart(2, "0") : null
}

export function proposeProjectLinks(input: {
  rootFolderId: string
  folders: MatchFolder[]
  projects: MatchProject[]
}): { proposals: LinkProposal[]; unmatchedFolders: { driveFolderId: string; name: string; kind: string }[] } {
  const byId = new Map(input.folders.map((folder) => [folder.driveFolderId, folder]))
  const children = (id: string) => input.folders.filter((folder) => folder.parentId === id)
  const depthOf = (folder: MatchFolder) => {
    let depth = 0
    let current: MatchFolder | undefined = folder
    while (current && current.parentId && current.driveFolderId !== input.rootFolderId && depth < 20) {
      depth += 1
      current = byId.get(current.parentId)
    }
    return depth
  }

  const proposals: LinkProposal[] = []
  const unmatched: { driveFolderId: string; name: string; kind: string }[] = []

  // 1. 0_工作區 的編號資料夾
  const workspaces = input.folders.filter((folder) => folder.name.trim() === "0_工作區")
  for (const workspace of workspaces) {
    const archive = children(workspace.driveFolderId).find((folder) => folder.name.includes("封存"))
    const numbered = [
      ...children(workspace.driveFolderId).map((folder) => ({ folder, archived: false })),
      ...(archive ? children(archive.driveFolderId).map((folder) => ({ folder, archived: true })) : []),
    ].filter(({ folder }) => folderNo(folder.name) !== null)

    for (const { folder, archived } of numbered) {
      const no = folderNo(folder.name)
      const sameNo = input.projects.filter((project) => project.legacyFolderNo?.padStart(2, "0") === no)
      if (sameNo.length === 0) {
        unmatched.push({ driveFolderId: folder.driveFolderId, name: folder.name, kind: archived ? "封存的專案" : "0_工作區" })
        continue
      }
      // 同號不只一個專案：比名稱，封存資料夾優先配給已結案的專案。
      const ranked = sameNo
        .map((project) => ({ project, score: projectScore(project, folder.name) + (archived === project.closed ? 0.2 : 0) }))
        .sort((a, b) => b.score - a.score)
      const pick = ranked[0].project
      proposals.push({
        projectId: pick.id,
        driveFolderId: folder.driveFolderId,
        role: archived ? "ARCHIVE" : "LEGACY_WORKSPACE",
        score: 1,
        reason: sameNo.length > 1 ? `編號 ${no} 相同（同號 ${sameNo.length} 個，依名稱選）` : `編號 ${no} 相同`,
      })
    }
  }

  // 2、3. 名稱相似：根目錄的 [ PROJECT ] 資料夾、任何深度三層內含「共用」的資料夾。
  const nameCandidates = input.folders
    .map((folder) => {
      const isProject = folder.parentId === input.rootFolderId && /^\s*\[\s*(SIDE)?PROJECT/i.test(folder.name)
      const isShared = /共用/.test(folder.name) && depthOf(folder) <= 3
      return isProject ? { folder, role: "MAIN" as const } : isShared ? { folder, role: "CLIENT_SHARED" as const } : null
    })
    .filter((candidate): candidate is { folder: MatchFolder; role: "MAIN" | "CLIENT_SHARED" } => candidate !== null)

  for (const { folder, role } of nameCandidates) {
    const ranked = input.projects
      .map((project) => ({ project, score: projectScore(project, folder.name) }))
      .sort((a, b) => b.score - a.score)
    const best = ranked[0]
    if (!best || best.score < NAME_MATCH_THRESHOLD) {
      unmatched.push({ driveFolderId: folder.driveFolderId, name: folder.name, kind: role === "MAIN" ? "專案資料夾" : "共用資料夾" })
      continue
    }
    proposals.push({
      projectId: best.project.id,
      driveFolderId: folder.driveFolderId,
      role,
      score: Math.round(best.score * 100) / 100,
      reason: `名稱相似 ${best.score.toFixed(2)}`,
    })
  }

  return { proposals, unmatchedFolders: unmatched }
}
