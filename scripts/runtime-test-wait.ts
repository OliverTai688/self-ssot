/**
 * jsdom 檢查用的等待與時鐘工具（穩定化：不靠固定延遲、不靠真實時鐘）。
 *
 * settled()：等「畫面真的畫完」——runtime 排進來的短計時器（≤ 100ms，含 harness 用 setTimeout 模擬的
 * requestAnimationFrame）都跑完、微任務清空、DOM 連續兩輪沒有變動。電腦再慢都會等到條件成立，
 * 而不是賭 40ms 夠不夠。長計時器（自動保存的去抖動、輪詢）不算，否則永遠等不完。
 * 必須在掛載 runtime 之前呼叫 trackTimers()，才看得到它排的計時器。
 *
 * withFixedClock()：把「現在」固定在今天的某個時分（日期不變），給依時間出不同提示的檢查用。
 * runtime 掛載時抓住當下的 globalThis.Date（第 24 輪示範時鐘關閉時），所以要在掛載前換、掛載後才還原。
 */

const SHORT_MS = 100
let pending = 0
let installed = false

export function trackTimers() {
  if (installed) return
  installed = true
  const g = globalThis as unknown as {
    setTimeout: (fn: (...a: unknown[]) => void, ms?: number, ...rest: unknown[]) => unknown
    clearTimeout: (id: unknown) => void
  }
  const realSet = g.setTimeout
  const realClear = g.clearTimeout
  const shortIds = new Set<unknown>()
  g.setTimeout = (fn, ms = 0, ...rest) => {
    const short = typeof fn === "function" && (Number(ms) || 0) <= SHORT_MS
    let id: unknown
    const wrapped = (...a: unknown[]) => {
      if (shortIds.delete(id)) pending--
      fn(...a)
    }
    id = realSet(short ? wrapped : fn, ms, ...rest)
    if (short) {
      shortIds.add(id)
      pending++
    }
    return id
  }
  g.clearTimeout = (id) => {
    if (shortIds.delete(id)) pending--
    realClear(id)
  }
}

const macrotask = () => new Promise<void>((resolve) => setImmediate(resolve))

/** 等 runtime 畫完（見檔頭）。maxMs 只是保險絲：超過就照現況往下走，不會無限等。 */
export async function settled(root?: Node | null, maxMs = 5000): Promise<void> {
  const start = Date.now()
  let changed = true
  const win = (root?.ownerDocument?.defaultView ?? (globalThis as { window?: unknown }).window) as { MutationObserver?: typeof MutationObserver } | undefined
  const Observer = win?.MutationObserver
  const observer = root && Observer ? new Observer(() => (changed = true)) : null
  observer?.observe(root as Node, { subtree: true, childList: true, attributes: true, characterData: true })
  try {
    let quietRounds = 0
    while (Date.now() - start < maxMs) {
      changed = false
      await macrotask()
      await macrotask()
      if (pending === 0 && !changed) {
        if (++quietRounds >= 2) return
      } else {
        quietRounds = 0
        // 有計時器在等：讓出時間給它，不空轉
        if (pending > 0) await new Promise<void>((resolve) => setTimeout(resolve, 5))
      }
    }
  } finally {
    observer?.disconnect()
  }
}

/** 在 fn 執行期間（含 fn 裡的掛載）把「現在」固定成今天的 hh:mm。 */
export async function withFixedClock<T>(hhmm: string, fn: () => Promise<T>): Promise<T> {
  const RealDate = globalThis.Date
  const [h, m] = hhmm.split(":").map(Number)
  const target = new RealDate()
  target.setHours(h, m, 0, 0)
  const offset = target.getTime() - RealDate.now()
  class FixedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length) super(...(args as [number]))
      else super(RealDate.now() + offset)
    }
    static now() {
      return RealDate.now() + offset
    }
  }
  globalThis.Date = FixedDate as unknown as DateConstructor
  try {
    return await fn()
  } finally {
    globalThis.Date = RealDate
  }
}

/**
 * 第 41 輪：日誌「今天」分頁在收工前 30 分會自動換成只有收工清單的「收工」分頁（after J-14），
 * 所以畫面內容依跑檢查的真實時間而變。整支檢查要看「今天」分頁時，在掛載前呼叫一次，
 * 把「現在」固定在今天中午（日期不變；之後的 withFixedClock 仍然可以再換成別的時刻）。
 */
export function freezeClockAtNoon(): void {
  const RealDate = globalThis.Date
  const noon = new RealDate()
  noon.setHours(12, 0, 0, 0)
  const offset = noon.getTime() - RealDate.now()
  class NoonDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length) super(...(args as [number]))
      else super(RealDate.now() + offset)
    }
    static now() {
      return RealDate.now() + offset
    }
  }
  globalThis.Date = NoonDate as unknown as DateConstructor
}
