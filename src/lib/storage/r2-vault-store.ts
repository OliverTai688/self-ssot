import "server-only"

import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3"

import type { VaultStore } from "@/lib/drive/vault-store"
import { headObject } from "@/lib/storage/object-head"
import { getR2BucketName, getR2Client } from "@/lib/storage/r2-client"

/**
 * R2 上的保險庫。
 *
 * `put` 先 HeadObject：已經存在就不再傳（同內容同 key）。設了保留鎖之後，
 * 覆寫既有物件會被 R2 拒絕 —— 先問過就不會撞上。
 */
export function createR2VaultStore(): VaultStore {
  const bucket = getR2BucketName()
  return {
    bucket,
    async has(key) {
      return (await headObject(bucket, key)) !== null
    },
    async put(key, bytes, contentType) {
      if (await headObject(bucket, key)) return
      await getR2Client().send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType }),
      )
    },
    async get(key) {
      try {
        const result = await getR2Client().send(new GetObjectCommand({ Bucket: bucket, Key: key }))
        if (!result.Body) return null
        return Buffer.from(await result.Body.transformToByteArray())
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode
        if (status === 404) return null
        throw error
      }
    },
  }
}
