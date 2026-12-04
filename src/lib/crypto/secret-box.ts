import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"

/**
 * 把要長期保存的憑證（目前只有 Google refresh token）加密後才寫進資料庫（RES-043 §4.2）。
 *
 * AES-256-GCM：同時保證機密性與完整性 —— 被改過的密文解不開，而不是解出亂碼。
 * 金鑰從環境變數讀，不進資料庫：資料庫外洩時拿到的只是密文。
 *
 * 格式 `v1.<iv>.<tag>.<ciphertext>`（base64url）。版本前綴讓之後換金鑰時，
 * 新舊密文可以並存、逐筆重加密，而不是一次全部作廢。
 *
 * 這支不 import "server-only"：驗證腳本要直接測它。它本身不讀任何東西進用戶端 ——
 * 呼叫它的服務層才是 server-only 的邊界。
 */

const VERSION = "v1"
const IV_BYTES = 12
const KEY_BYTES = 32

export class SecretBoxError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SecretBoxError"
  }
}

/** 金鑰是 32 bytes 的 base64（`openssl rand -base64 32`）。長度不對就拒絕，不截斷也不補。 */
export function parseSecretBoxKey(raw: string | undefined | null): Buffer {
  if (!raw) throw new SecretBoxError("missing_key")
  const key = Buffer.from(raw.trim(), "base64")
  if (key.length !== KEY_BYTES) throw new SecretBoxError("bad_key_length")
  return key
}

export function sealSecret(plaintext: string, key: Buffer): string {
  if (key.length !== KEY_BYTES) throw new SecretBoxError("bad_key_length")
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".")
}

export function openSecret(sealed: string, key: Buffer): string {
  const parts = sealed.split(".")
  if (parts.length !== 4 || parts[0] !== VERSION) throw new SecretBoxError("bad_format")
  const [, ivPart, tagPart, dataPart] = parts
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64url"))
    decipher.setAuthTag(Buffer.from(tagPart, "base64url"))
    return Buffer.concat([decipher.update(Buffer.from(dataPart, "base64url")), decipher.final()]).toString("utf8")
  } catch {
    // 金鑰錯或密文被改：兩者都不該透露是哪一種。
    throw new SecretBoxError("cannot_open")
  }
}
