/**
 * 保險庫的位元組放在哪裡（RES-043 §7）。
 *
 * 服務層只認這個介面：正式環境是 R2，驗證腳本用本機資料夾。
 * 只有 `has` 和 `put`，**沒有 delete、沒有覆寫**：保險庫只新增。
 * `put` 遇到已經存在的 key 直接視為成功 —— key 本身就是內容雜湊，存在就代表內容相同。
 */

import { createHash } from "node:crypto"
import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
import path from "node:path"

export interface VaultStore {
  readonly bucket: string
  has(key: string): Promise<boolean>
  put(key: string, bytes: Buffer, contentType: string): Promise<void>
  get(key: string): Promise<Buffer | null>
}

export function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex")
}

/** 驗證腳本用：把 key 當成相對路徑寫進一個資料夾。 */
export function createLocalVaultStore(root: string, bucket = "local-vault"): VaultStore {
  const resolve = (key: string) => {
    if (key.includes("..")) throw new Error("bad_key")
    return path.join(root, key)
  }
  return {
    bucket,
    async has(key) {
      try {
        await stat(resolve(key))
        return true
      } catch {
        return false
      }
    },
    async put(key, bytes) {
      const file = resolve(key)
      try {
        await stat(file)
        return
      } catch {
        // 不存在才寫。
      }
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, bytes, { flag: "wx" })
    },
    async get(key) {
      try {
        return await readFile(resolve(key))
      } catch {
        return null
      }
    },
  }
}
