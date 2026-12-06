import "server-only"

import { Prisma } from "@prisma/client"

import {
  parseEnabledExternalProviders,
  type ExternalIdentityOnUser,
  type ExternalProvider,
  type RecordedLink,
} from "@/lib/auth/external-identity-contract"
import { db } from "@/lib/db"

/**
 * 外部帳號連結的資料層（RES-040 §5 · EXTID-001）。
 *
 * 只有三個入口會寫：`/auth/callback` 的連結分支、設定頁的「確認」與「解除連結」。
 * 呼叫者負責先確認目前登入的人就是 profileId（requireUser + Supabase 的 identity 屬於這個 session）。
 */

export function enabledExternalProviders(): ExternalProvider[] {
  return parseEnabledExternalProviders(process.env.PERSONAL_OS_EXTERNAL_LOGIN_PROVIDERS)
}

/** 用 Auth UID 找 Profile，不退回 email（外部登入不能走 email 綁定那條路）。 */
export async function findProfileIdByAuthUserId(authUserId: string | null | undefined): Promise<string | null> {
  if (!authUserId) return null
  const profile = await db.profile.findUnique({ where: { authUserId }, select: { id: true } })
  return profile?.id ?? null
}

export type ExternalLinkRecord = RecordedLink & { displayName: string | null; linkedAt: Date | null }

export async function listLinkedExternalIdentities(profileId: string): Promise<ExternalLinkRecord[]> {
  const rows = await db.externalIdentity.findMany({
    where: { profileId, status: "linked" },
    select: { provider: true, subject: true, displayName: true, linkedAt: true },
  })
  return rows.flatMap((row) =>
    row.provider === "discord" || row.provider === "line" || row.provider === "telegram"
      ? [{ provider: row.provider, subject: row.subject, displayName: row.displayName, linkedAt: row.linkedAt }]
      : [],
  )
}

export type RecordLinkResult = { ok: true } | { ok: false; reason: "conflict" }

/**
 * 記下一個連結。
 *
 * - 同一個平台帳號已經連結到**別人**（status=linked）→ conflict，不動。
 * - 已經解除連結的舊列（別人或自己的）→ 清掉後重建，讓 (provider, subject) 可以重新使用。
 * - 本人同一個平台換了另一個帳號 → 以 (profileId, provider) 為準改成新的 subject。
 */
export async function recordExternalLink(profileId: string, identity: ExternalIdentityOnUser): Promise<RecordLinkResult> {
  try {
    return await db.$transaction(async (tx) => {
      const holder = await tx.externalIdentity.findUnique({
        where: { provider_subject: { provider: identity.provider, subject: identity.subject } },
        select: { id: true, profileId: true, status: true },
      })
      if (holder && holder.profileId !== profileId) {
        if (holder.status === "linked") return { ok: false, reason: "conflict" } as const
        await tx.externalIdentity.delete({ where: { id: holder.id } })
      }

      const now = new Date()
      await tx.externalIdentity.upsert({
        where: { profileId_provider: { profileId, provider: identity.provider } },
        create: {
          profileId,
          provider: identity.provider,
          subject: identity.subject,
          authIdentityId: identity.authIdentityId,
          displayName: identity.displayName,
          status: "linked",
          linkedAt: now,
        },
        update: {
          subject: identity.subject,
          authIdentityId: identity.authIdentityId,
          displayName: identity.displayName,
          status: "linked",
          linkedAt: now,
          unlinkedAt: null,
        },
      })
      return { ok: true } as const
    })
  } catch (error) {
    // 兩個請求同時搶同一個平台帳號：unique 擋下來的就是 conflict。
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: false, reason: "conflict" }
    }
    throw error
  }
}

export async function markExternalUnlinked(profileId: string, provider: ExternalProvider): Promise<void> {
  await db.externalIdentity.updateMany({
    where: { profileId, provider, status: "linked" },
    data: { status: "unlinked", unlinkedAt: new Date() },
  })
}
