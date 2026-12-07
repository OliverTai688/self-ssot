import "server-only"

import type { MediaStorage } from "@/lib/services/operating-media.service"
import { headObject } from "@/lib/storage/object-head"
import { createDownloadUrl, createUploadUrl } from "@/lib/storage/presigned-url"
import { getR2BucketName } from "@/lib/storage/r2-client"

/** 錄音（節奏紀錄、活動、實況訪談）共用的 R2：上傳 15 分鐘、下載 5 分鐘的簽名網址，完成時 HeadObject 對大小與型別。 */
export const liveMediaStorage: MediaStorage = {
  bucket: () => getR2BucketName(),
  uploadUrl: (bucket, key, contentType) => createUploadUrl(bucket, key, contentType),
  downloadUrl: (bucket, key, name) => createDownloadUrl(bucket, key, name ? { downloadName: name } : undefined),
  head: async (bucket, key) => {
    const h = await headObject(bucket, key)
    return h ? { bytes: h.bytes, contentType: h.contentType } : null
  },
}
