/**
 * Next 伺服器啟動時會把 AsyncLocalStorage 掛到 globalThis（next/dist/server/node-environment-baseline），
 * 它的 work-async-storage 才是真的每請求儲存；純 tsx 腳本沒有這一步，拿到的是假的（run 會丟錯）。
 * 檢查腳本要驗「席位快取掛在每請求 work store 上」時，第一行 import 這支，跟伺服器同一個條件。
 */
import { AsyncLocalStorage } from "node:async_hooks"

const g = globalThis as unknown as { AsyncLocalStorage?: typeof AsyncLocalStorage }
g.AsyncLocalStorage ??= AsyncLocalStorage
