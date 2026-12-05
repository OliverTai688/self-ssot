/**
 * 雲端重組的編譯（RES-043 GD-4）。純函式：把 Owner 核准的整理計畫變成一串依序執行的動作。
 *
 * 計畫只描述「結果」：哪些資料夾整個搬到哪個路徑、哪些檔案單獨搬到哪個資料夾、哪些空分區要先建好。
 * 這裡負責：
 * - 算出要新建的資料夾（每條目標路徑的每一層），依深度排序；
 * - 擋下會互相打架的計畫：同一個東西搬兩次、搬進一個也要被搬走的資料夾、兩個資料夾搬到同一個路徑；
 * - 排出順序：先建資料夾、再整個搬資料夾、最後單檔搬。
 *
 * 不連雲端、不讀資料庫，驗證腳本直接餵假資料。
 */

export type ReorgPlan = {
  version: 1
  /** 要先建好的資料夾（例如還沒有任何檔案的專案分區）。 */
  skeleton: string[]
  folderMoves: { folderId: string; newPath: string }[]
  fileMoves: { fileId: string; newDir: string }[]
}

export type ReorgFolder = { id: string; parentId: string | null; name: string }
export type ReorgFile = { fileId: string; parentId: string | null; name: string }

export type ReorgActionKind = "create_folder" | "move_folder" | "move_file"

export type CompiledAction = {
  seq: number
  kind: ReorgActionKind
  targetId: string | null
  /** 這一步完成後，東西在哪個路徑（2_2026 Projects 底下）。 */
  toPath: string
  fromParentId: string | null
  oldName: string | null
  newName: string | null
  fileCount: number
}

/** 路徑裡的斜線是分隔符；名稱本身含「/」的資料夾，計畫裡寫成全形「／」。 */
export function displaySegment(name: string): string {
  return name.trim().replace(/\//g, "／")
}

export function splitPath(path: string): string[] {
  return path.split("/").map((segment) => segment.trim()).filter(Boolean)
}

export function parentPath(path: string): string {
  return splitPath(path).slice(0, -1).join("/")
}

function prefixes(path: string): string[] {
  const parts = splitPath(path)
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"))
}

function isUnder(path: string, ancestor: string): boolean {
  return path === ancestor || path.startsWith(ancestor + "/")
}

export function compileReorg(input: {
  plan: ReorgPlan
  folders: ReorgFolder[]
  files: ReorgFile[]
}): { actions: CompiledAction[]; errors: string[] } {
  const errors: string[] = []
  const folderById = new Map(input.folders.map((folder) => [folder.id, folder]))
  const fileById = new Map(input.files.map((file) => [file.fileId, file]))
  const childrenOf = new Map<string, ReorgFolder[]>()
  for (const folder of input.folders) {
    if (!folder.parentId) continue
    const list = childrenOf.get(folder.parentId) ?? []
    list.push(folder)
    childrenOf.set(folder.parentId, list)
  }
  const filesIn = new Map<string, number>()
  for (const file of input.files) if (file.parentId) filesIn.set(file.parentId, (filesIn.get(file.parentId) ?? 0) + 1)
  const subtreeFiles = (id: string): number =>
    (filesIn.get(id) ?? 0) + (childrenOf.get(id) ?? []).reduce((sum, child) => sum + subtreeFiles(child.id), 0)

  for (const path of [...input.plan.skeleton, ...input.plan.folderMoves.map((m) => m.newPath), ...input.plan.fileMoves.map((m) => m.newDir)]) {
    if (splitPath(path).length === 0) errors.push(`空的路徑`)
    if (splitPath(path).some((segment) => segment === "." || segment === "..")) errors.push(`路徑不能有 . 或 ..：${path}`)
  }

  // 搬移的資料夾：不能重複、目標不能重複、祖先不能也在搬。
  const movedFolderIds = new Set<string>()
  const targetPaths = new Map<string, string>()
  for (const move of input.plan.folderMoves) {
    if (!folderById.has(move.folderId)) errors.push(`資料夾不在登記簿：${move.folderId}`)
    if (movedFolderIds.has(move.folderId)) errors.push(`資料夾搬了兩次：${move.folderId}`)
    movedFolderIds.add(move.folderId)
    const path = splitPath(move.newPath).join("/")
    if (targetPaths.has(path)) errors.push(`兩個資料夾搬到同一個路徑：${path}`)
    targetPaths.set(path, move.folderId)
  }
  const ancestorMoved = (parentId: string | null): string | null => {
    let current = parentId ? folderById.get(parentId) : undefined
    let guard = 0
    while (current && guard < 50) {
      if (movedFolderIds.has(current.id)) return current.id
      current = current.parentId ? folderById.get(current.parentId) : undefined
      guard += 1
    }
    return null
  }
  for (const move of input.plan.folderMoves) {
    const folder = folderById.get(move.folderId)
    if (folder && ancestorMoved(folder.parentId)) errors.push(`資料夾已經跟著上層搬，不能再單獨搬：${folder.name}`)
  }
  const movedFileIds = new Set<string>()
  for (const move of input.plan.fileMoves) {
    const file = fileById.get(move.fileId)
    if (!file) errors.push(`檔案不在登記簿：${move.fileId}`)
    if (movedFileIds.has(move.fileId)) errors.push(`檔案搬了兩次：${move.fileId}`)
    movedFileIds.add(move.fileId)
    if (file && ancestorMoved(file.parentId)) errors.push(`檔案已經跟著資料夾搬，不能再單獨搬：${file.name}`)
  }

  // 要新建的資料夾：每條目標路徑的每一層；整個搬過去的資料夾本身不用建。
  const creates = new Set<string>()
  for (const path of input.plan.skeleton) prefixes(path).forEach((p) => creates.add(p))
  for (const move of input.plan.fileMoves) prefixes(move.newDir).forEach((p) => creates.add(p))
  for (const move of input.plan.folderMoves) prefixes(parentPath(move.newPath)).forEach((p) => creates.add(p))
  for (const path of creates) {
    for (const target of targetPaths.keys()) {
      if (isUnder(path, target)) errors.push(`要新建的資料夾和搬過去的資料夾衝突：${path}`)
    }
  }
  for (const move of input.plan.fileMoves) {
    for (const target of targetPaths.keys()) {
      if (isUnder(splitPath(move.newDir).join("/"), target)) errors.push(`檔案搬進一個整個搬過去的資料夾：${move.newDir}`)
    }
  }

  const actions: CompiledAction[] = []
  const push = (action: Omit<CompiledAction, "seq">) => actions.push({ ...action, seq: actions.length + 1 })
  const byDepth = (a: string, b: string) => splitPath(a).length - splitPath(b).length || a.localeCompare(b)

  for (const path of [...creates].sort(byDepth)) {
    push({ kind: "create_folder", targetId: null, toPath: path, fromParentId: null, oldName: null, newName: splitPath(path).at(-1) ?? null, fileCount: 0 })
  }
  for (const move of [...input.plan.folderMoves].sort((a, b) => byDepth(a.newPath, b.newPath))) {
    const folder = folderById.get(move.folderId)
    if (!folder) continue
    const last = splitPath(move.newPath).at(-1) ?? ""
    push({
      kind: "move_folder",
      targetId: folder.id,
      toPath: splitPath(move.newPath).join("/"),
      fromParentId: folder.parentId,
      oldName: folder.name,
      // 名稱只有真的不同才改；含「/」的原名在計畫裡是全形，不算改名。
      newName: last !== displaySegment(folder.name) ? last : null,
      fileCount: subtreeFiles(folder.id),
    })
  }
  for (const move of [...input.plan.fileMoves].sort((a, b) => byDepth(a.newDir, b.newDir))) {
    const file = fileById.get(move.fileId)
    if (!file) continue
    push({
      kind: "move_file",
      targetId: file.fileId,
      toPath: splitPath(move.newDir).join("/"),
      fromParentId: file.parentId,
      oldName: file.name,
      newName: null,
      fileCount: 1,
    })
  }
  return { actions, errors }
}

/* ------------------------------------------------------------------ */
/* 權限：搬完之後，原本看得到的人還要看得到                              */
/* ------------------------------------------------------------------ */

export type AccessEntry = { type: string; role: string; emailAddress?: string; domain?: string }

const ROLE_RANK: Record<string, number> = { reader: 1, commenter: 2, writer: 3, owner: 3, fileOrganizer: 4, organizer: 5 }

function principalKey(entry: AccessEntry): string {
  if (entry.type === "anyone") return "anyone"
  if (entry.type === "domain") return "domain:" + (entry.domain ?? "?").toLowerCase()
  return entry.type + ":" + (entry.emailAddress ?? "?").toLowerCase()
}

/**
 * 東西從舊的上層搬到新的上層後，會失去哪些人的繼承權限。
 * 東西自己身上直接分享的權限會跟著走，所以只比上層；擁有者的權限在繼承時視同編輯者。
 */
export function accessLoss(oldParent: AccessEntry[], newParent: AccessEntry[]): { key: string; from: string; to: string | null }[] {
  const best = new Map<string, number>()
  for (const entry of newParent) {
    const key = principalKey(entry)
    best.set(key, Math.max(best.get(key) ?? 0, ROLE_RANK[entry.role] ?? 0))
  }
  const lost: { key: string; from: string; to: string | null }[] = []
  const seen = new Set<string>()
  for (const entry of oldParent) {
    const key = principalKey(entry)
    if (seen.has(key)) continue
    seen.add(key)
    const have = best.get(key) ?? 0
    if (have < (ROLE_RANK[entry.role] ?? 0)) {
      const to = Object.entries(ROLE_RANK).find(([, rank]) => rank === have)?.[0] ?? null
      lost.push({ key, from: entry.role, to })
    }
  }
  return lost
}

/** 給畫面與紀錄用：email 只留前三個字和網域。 */
export function maskPrincipal(key: string): string {
  return key.replace(/^(user|group):(.{0,3})[^@]*@/, (_m, type: string, head: string) => `${type}:${head}…@`)
}
