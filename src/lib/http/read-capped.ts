/* 第 43 輪：上傳與匯出路由共用——邊讀邊數，不把整包請求讀進記憶體（第 15 輪 carry：formData 先驗大小）。 */

/** 讀請求內文，最多 cap 位元組；超過就取消讀取、回 too_large（不把整包讀進記憶體）。 */
export async function readCapped(request: Request, cap: number): Promise<Uint8Array<ArrayBuffer> | "too_large"> {
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array(new ArrayBuffer(0))
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > cap) {
      await reader.cancel().catch(() => {})
      return "too_large"
    }
    chunks.push(value)
  }
  const out = new Uint8Array(new ArrayBuffer(total))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}
