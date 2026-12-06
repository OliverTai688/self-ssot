"use server"

import { redirect } from "next/navigation"

import {
  EXTERNAL_PROVIDER_INFO,
  externalIdentitiesOnUser,
  parseExternalProvider,
} from "@/lib/auth/external-identity-contract"
import { resolveCurrentUser } from "@/lib/services/auth.service"
import {
  findProfileIdByAuthUserId,
  markExternalUnlinked,
  recordExternalLink,
} from "@/lib/services/external-identity.service"
import { createServerSupabaseClient } from "@/lib/supabase/server"

const ACCOUNTS_PATH = "/settings/accounts"

function back(status: string): never {
  redirect(`${ACCOUNTS_PATH}?status=${encodeURIComponent(status)}`)
}

/**
 * 目前登入的人 + 他的 Supabase 使用者。兩邊要對得上（Profile.authUserId = Supabase user id），
 * 否則不動任何資料：連結只能改自己的。
 */
async function currentSupabaseOwner() {
  const auth = await resolveCurrentUser()
  if (!auth.user || auth.mode !== "supabase") return null
  const supabase = await createServerSupabaseClient()
  if (!supabase) return null
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) return null
  const profileId = await findProfileIdByAuthUserId(data.user.id)
  if (!profileId || profileId !== auth.user.id) return null
  return { supabase, user: data.user, profileId }
}

/**
 * 確認一個 Supabase 已經掛上、但我們還沒記錄的外部帳號（例如 Supabase 依相同 email 自動連結的）。
 * 本人在已登入的狀態下按「確認」，才會變成可以拿來登入的連結。
 */
export async function confirmExternalAccountAction(formData: FormData) {
  const provider = parseExternalProvider(String(formData.get("provider") ?? ""))
  if (!provider) back("link_disabled")
  const owner = await currentSupabaseOwner()
  if (!owner) back("link_unavailable")

  const identity = externalIdentitiesOnUser(owner.user.identities).find((e) => e.provider === provider)
  if (!identity) back("link_failed")

  const result = await recordExternalLink(owner.profileId, identity)
  back(result.ok ? "linked" : "link_conflict")
}

/** 解除連結：先在 Supabase 拿掉 identity，成功才在我們這邊標成 unlinked。 */
export async function unlinkExternalAccountAction(formData: FormData) {
  const provider = parseExternalProvider(String(formData.get("provider") ?? ""))
  if (!provider) back("unlink_failed")
  const owner = await currentSupabaseOwner()
  if (!owner) back("link_unavailable")

  const supabaseProvider = EXTERNAL_PROVIDER_INFO[provider].supabaseProvider
  const identity = (owner.user.identities ?? []).find((i) => i.provider === supabaseProvider)

  if (identity) {
    // Supabase 規定至少留一種登入方式；只剩這一個時會失敗，正好是我們要的。
    const { error } = await owner.supabase.auth.unlinkIdentity(identity)
    if (error) {
      console.warn("[auth] unlinkIdentity failed", { provider, code: error.code, status: error.status })
      back("unlink_failed")
    }
  }

  await markExternalUnlinked(owner.profileId, provider)
  back("unlinked")
}
