import "server-only"

import { resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { readUiDataMode } from "@/lib/config/ui-data-mode"
import type { AuthenticatedUser } from "@/lib/services/auth.service"
import { loadOperatingSettings } from "@/lib/services/operating-settings.service"
import { findOperatingWorkspaceId, loadOperatingStore } from "@/lib/services/operating-store.service"
import { OPERATING_WORKSPACE_SLUG } from "@/lib/services/operating-commands.service"
import { parseUiDataMode } from "@/lib/ui-data/yuanzhan/mode"
import { createV5State } from "@/lib/ui-data/yuanzhan/v5-state"

/**
 * 系統診斷「工作台資料來源」（PLN-077 第 32 輪；原本在 設定 › 組織 的 orgSourcesHtml）。
 * Next 的 /admin 已整個導回工作台，所以畫面在 設定 › 組織設定 › 系統診斷（/api/company/settings/diagnostics）。
 *
 * 內容與原本那塊相同：資料模式、fixture 版本、契約與文件份數、專案／工作／帳本筆數，
 * 以及這份資料是真的（資料庫）還是合成的（fixtures）。數字跟工作台用同一條路算：
 * 同一份 createV5State（database 模式先讀 store），所以 Admin 看到的就是工作台載進來的東西。
 *
 * 只給負責人席位（含共用帳號）；其他人回 null —— 筆數也是公司營運資訊。
 * 第 46 輪：拿掉 Profile 角色 OWNER 的旁路（沒有席位、或席位是成員，Profile 是 OWNER 也不給），與席位 API 同一個判斷。
 */
export type OperatingDataSourceReport = {
  mode: string
  dataSource: string
  fixtureVersion: string
  docs: number
  projects: number
  issues: number
  txns: number
  synthetic: boolean
}

export async function loadOperatingDataSourceReport(user: AuthenticatedUser): Promise<OperatingDataSourceReport | null> {
  const seat = resolveYuanzhanSeat(user.email)
  if (!seat || seat.role !== "owner") return null

  const settings = await loadOperatingSettings(user, seat)
  const configured = settings.org["org.dataMode"]
  const mode = typeof configured === "string" && configured !== "inherit" ? parseUiDataMode(configured) : readUiDataMode()
  const dataSource = readOperatingDataSource()

  let store = null
  if (dataSource === "database") {
    const workspaceId = await findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG)
    store = workspaceId ? await loadOperatingStore(workspaceId, user.id) : null
  }
  const state = createV5State(mode, seat, null, dataSource, store)
  const data = state.data as unknown as Record<string, unknown[] | undefined>
  return {
    mode,
    dataSource,
    fixtureVersion: state.fixtureVersion,
    docs: (data.docs ?? []).length,
    projects: (data.projects ?? []).length,
    issues: (data.issues ?? []).length,
    txns: (data.txns ?? []).length,
    synthetic: dataSource !== "database",
  }
}
