import Link from "next/link"
import { redirect } from "next/navigation"
import { resolveCurrentUser } from "@/lib/services/auth.service"
import { createLoginPath } from "@/lib/auth/redirect"
import { getYuanzhanSeats, resolveYuanzhanSeat } from "@/lib/auth/yuanzhan-actor"
import { readOperatingDataSource } from "@/lib/config/operating-data-source"
import { findOperatingWorkspaceId, loadOperatingStore } from "@/lib/services/operating-store.service"
import { wasPresented } from "@/lib/services/viewer-gate"
import { OPERATING_WORKSPACE_SLUG, readOperatingVersion } from "@/lib/services/operating-commands.service"
import { readUiDataMode } from "@/lib/config/ui-data-mode"
import { operatingSettingsCatalog, loadOperatingSettings } from "@/lib/services/operating-settings.service"
import { parseUiDataMode } from "@/lib/ui-data/yuanzhan/mode"
import { createV5State } from "@/lib/ui-data/yuanzhan/v5-state"
import { listInactiveMemberPeople } from "@/lib/services/yuanzhan-seat.service"
import { V5Desktop } from "@/components/yuanzhan/v5/desktop"

export const dynamic = "force-dynamic"
export const metadata = { title: "圓展營運工作台" }

export default async function OperatingPage() {
  const auth = await resolveCurrentUser()
  if (!auth.user) redirect(createLoginPath("/company/operating", auth.status))

  // 席位由登入的 email 決定：進來就是自己，工作台裡不能換人。
  const seat = resolveYuanzhanSeat(auth.user.email)
  if (!seat) {
    return (
      <main className="min-h-screen bg-background px-6 py-10 text-foreground">
        <div className="mx-auto flex min-h-[calc(100vh-5rem)] w-full max-w-md flex-col justify-center gap-4">
          <h1 className="text-2xl font-semibold tracking-tight">沒有營運工作台席位</h1>
          <p className="text-sm text-muted-foreground">
            {auth.user.email} 可以使用 Personal OS，但還沒有被指派圓展營運工作台的席位。
            公司資料依契約 §18 保密義務只開放給有席位的成員。
          </p>
          <p className="text-xs text-muted-foreground">
            要開通，請負責人在工作台的 設定 › 組織 › 成員與席位 加入這個 email；
            若席位已被停用，也是在那裡恢復。
          </p>
          <div className="flex gap-3 text-sm">
            <Link className="underline underline-offset-4" href="/work">
              前往工作專案
            </Link>
            <Link className="underline underline-offset-4" href="/login?ws=company">
              換一個帳號登入
            </Link>
          </div>
        </div>
      </main>
    )
  }

  const user = auth.user
  // 資料來源與資料模式是兩件事：mode 決定畫面上有沒有範例，dataSource 決定輸入的東西會不會留下。
  const dataSource = readOperatingDataSource()

  // database 模式才讀資料庫。讀取不建立 workspace —— 打開頁面不該在資料庫留下東西；
  // 還沒有 workspace 就是第一次使用，那時的空白是真的空白。
  // 第 26m 輪（載入優化）：設定、store、已停用成員三條互不相依，同時讀；每一次依序往返資料庫都直接加在開頁時間上。
  // store 這條內部仍是「版本先讀、資料後讀」（版本與 workspace 查詢彼此無關，一起送）。
  const loadStore = async (): Promise<{ store: Awaited<ReturnType<typeof loadOperatingStore>> | null; storeVersion: number | undefined }> => {
    if (dataSource !== "database") return { store: null, storeVersion: undefined }
    try {
      // 版本先讀、資料後讀：之後的寫入一定比這個版本新，工作台會把它併進來。
      const [storeVersion, workspaceId] = await Promise.all([
        readOperatingVersion(),
        findOperatingWorkspaceId(OPERATING_WORKSPACE_SLUG),
      ])
      const store = workspaceId ? await loadOperatingStore(workspaceId, user.id) : null
      // 可見性集中關卡（第 39 輪）：送進瀏覽器的 store 一定要走過 presentStoreForViewer
      if (store && !wasPresented(store)) throw new Error("store 沒有經過可見性關卡。")
      return { store, storeVersion }
    } catch (error) {
      // 不退回 showcase／empty：靜默降級會讓人以為資料是空的，而不是讀取失敗了。
      console.error("[operating] failed to load the operating store", error)
      throw new Error("營運資料讀取失敗，請重新整理；若持續發生請檢查資料庫連線。")
    }
  }
  const [settings, { store, storeVersion }, inactivePeople] = await Promise.all([
    loadOperatingSettings(user, seat),
    loadStore(),
    // 已停用成員：只把代號顯示成名字，不進指派選單
    dataSource === "database" ? listInactiveMemberPeople() : Promise.resolve([]),
  ])
  // 組織設定可以覆寫環境變數決定的資料來源；inherit 就沿用 PERSONAL_OS_UI_DATA_MODE。
  const configuredMode = settings.org["org.dataMode"]
  const mode =
    typeof configuredMode === "string" && configuredMode !== "inherit"
      ? parseUiDataMode(configuredMode)
      : readUiDataMode()

  return (
    <V5Desktop
      key={`${user.id}:${seat.actor}:${mode}:${dataSource}`}
      initialState={createV5State(
        mode,
        seat,
        { ...settings, catalog: operatingSettingsCatalog(settings.orgEditable).all },
        dataSource,
        store,
        storeVersion,
        // 第 26l 輪（Owner #90）：每位有效成員一個人（共用帳號不代表任何人，不列）
        getYuanzhanSeats().filter((s) => !s.canSwitchActor).map((s) => ({ key: s.actor, name: s.name ?? null, role: s.role })),
        inactivePeople,
      )}
    />
  )
}
