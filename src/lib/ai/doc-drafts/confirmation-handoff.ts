/**
 * 文件草稿 → 確認層的介接點（新版介面 A-04，PLN-077 第 18 輪 → 第 15 輪 RES-048 ART-1～4）。
 *
 * 第 18 輪只做到「送去確認」：草稿狀態改成 submitted，記下誰、何時送的（operating_ai_drafts.handoff）。
 * 確認層（Artifact／ArtifactTemplate／ArtifactExtraction／ConfirmedFact）由 B 線第 15 輪建立；那一輪只要
 * 換掉 `CONFIRMATION_ADAPTER` 的實作：
 *
 *   accept(draft) → 建一份 Artifact（範本＝draft.template、狀態＝審閱中）與每一欄的 ArtifactExtraction，
 *                   回傳 artifactRef；之後「定稿上傳 → 欄位讀回 → 逐欄確認（可自核）→ ConfirmedFact」都在確認層。
 *
 * 呼叫端（operating-ai-drafts.service.ts 的 submitDraft）已經做完：建立者本人、狀態是 draft、寫稽核。
 * 介接點不得自己改寫帳、不得對外發送；確認層上線前回傳 artifactRef: null，畫面顯示「審閱中」。
 */

import { CONFIRMATION_LAYER_ADAPTER } from "@/lib/services/artifact-confirmation-adapter"

export type HandoffDraft = {
  id: string
  workspaceId: string
  ownerKey: string
  template: string | null
  title: string
  version: number
  fields: unknown
  subjectType: string | null
  subjectRef: string | null
}

export type HandoffResult = {
  /** 哪一個實作收下的（稽核用） */
  adapter: string
  /** 確認層的文件代號；確認層還沒上線時是 null */
  artifactRef: string | null
  /** 狀態列的下一格：審閱中 */
  stage: "review"
}

export type ConfirmationAdapter = { id: string; accept(draft: HandoffDraft): Promise<HandoffResult> }

/** 第 15 輪之前：只記錄「已送去確認」，不建確認層的資料列。 */
export const PENDING_CONFIRMATION_ADAPTER: ConfirmationAdapter = {
  id: "pending-confirmation-layer",
  async accept() {
    return { adapter: "pending-confirmation-layer", artifactRef: null, stage: "review" }
  },
}

/** 第 15 輪：換成確認層的實作（同一個介面；src/lib/services/artifact-confirmation-adapter.ts）。 */
export let CONFIRMATION_ADAPTER: ConfirmationAdapter = CONFIRMATION_LAYER_ADAPTER

/** 測試用：換成假的確認層，確認呼叫端只透過這個介面交接。 */
export function setConfirmationAdapterForTest(adapter: ConfirmationAdapter): void {
  CONFIRMATION_ADAPTER = adapter
}

/** 狀態列五格（A-04 ①）：草稿 vN → 審閱中 → 定稿上傳 → 欄位讀回 → 已確認。後三格屬確認層。 */
export const DRAFT_STAGES = ["draft", "review", "final_upload", "read_back", "confirmed"] as const
