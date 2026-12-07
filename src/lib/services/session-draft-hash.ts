import { createHash } from "node:crypto"

/**
 * 節奏紀錄 AI 草稿的雜湊（第 42 輪 · O-09）。草稿發出時記一份在 AI 帳本（operating_ai_drafts.fields 的 draftHash），
 * 存紀錄時比對：一字不差（空白不計）＝沒改過，伺服器拒絕。只存雜湊，不存草稿內容。
 */
export function sessionDraftHash(text: string): string {
  return createHash("sha256").update(String(text ?? "").replace(/\s+/g, " ").trim()).digest("hex")
}
