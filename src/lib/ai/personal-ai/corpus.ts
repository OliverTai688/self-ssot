import "server-only"

import { linesFromJournalRows, type JournalCorpus } from "@/lib/ai/journal-ai/corpus"
import { corpusObjectsFromStore } from "@/lib/ai/object-registry"
import { db } from "@/lib/db"
import { loadOperatingStoreWithPrivacy } from "@/lib/services/operating-store.service"

import { personalStoreSlice } from "./personal-ai"

/**
 * 個人 AI 的語料（AIINPUT-LEGACY-3）：只有本人的私人資料。
 *
 *   - 日誌：只查本人的私人日誌（authorId＝本人、visibility＝private）。團隊日誌一行都不帶，
 *     連本人自己寫的團隊日誌也不帶 —— 那是公司的，問公司 AI。
 *   - 物件：從本人看得到的工作台資料（loadOperatingStoreWithPrivacy，與畫面同一份可見性）
 *     再收窄成本人自己的私人部分（personalStoreSlice）。
 *   - 沒有專案、金流、活動脈絡。
 */
export async function loadPersonalCorpus(params: { workspaceId: string; profileId: string; seatKey: string; today?: string }): Promise<JournalCorpus> {
  const { workspaceId, profileId, seatKey, today } = params
  const [loaded, journalRows] = await Promise.all([
    loadOperatingStoreWithPrivacy(workspaceId, profileId),
    db.operatingJournalEntry.findMany({
      where: { workspaceId, authorId: profileId, visibility: "private" },
      orderBy: { onDate: "asc" },
    }),
  ])
  const { lines, dayTitles } = linesFromJournalRows(journalRows, () => seatKey)
  const objects = corpusObjectsFromStore(personalStoreSlice(loaded.store, loaded.privateDocOwners, seatKey))
  return { viewer: seatKey, seats: [seatKey], lines, dayTitles, objects, activity: [], ...(today ? { today } : {}) }
}
