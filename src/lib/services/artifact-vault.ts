import "server-only"

import os from "node:os"
import path from "node:path"

import { createLocalVaultStore, type VaultStore } from "@/lib/drive/vault-store"
import { createR2VaultStore } from "@/lib/storage/r2-vault-store"

/**
 * 確認文件定稿原檔的保險庫（第 43 輪 · RES-048 ART-2 carry：爭議時能重現原文件）。
 *
 *   - 正式環境（NODE_ENV=production）用 R2；保險庫只新增、不覆寫、不刪（vault-store.ts）。
 *   - 本機與拋棄式 DB 預設寫本機資料夾，不碰正式 R2；ARTIFACT_VAULT_DIR 指定資料夾、ARTIFACT_VAULT=r2 才改用 R2。
 *   - key 以內容雜湊命名：operating/{workspaceId}/artifact/{sha256}.docx（同內容同 key，重傳不重寫）。
 */
export function artifactVaultStore(): VaultStore {
  const dir = process.env.ARTIFACT_VAULT_DIR
  if (dir) return createLocalVaultStore(dir, "local-artifact-vault")
  if (process.env.NODE_ENV === "production" || process.env.ARTIFACT_VAULT === "r2") return createR2VaultStore()
  return createLocalVaultStore(path.join(os.tmpdir(), "yz-artifact-vault"), "local-artifact-vault")
}

export const artifactObjectKey = (workspaceId: string, sha256: string) => `operating/${workspaceId}/artifact/${sha256}.docx`

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
