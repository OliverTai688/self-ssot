import Link from "next/link"
import { CheckCircle2, CircleDashed, CircleHelp, Link2, Unlink } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  buildExternalAccountRows,
  EXTERNAL_STATUS_MESSAGES,
  externalIdentitiesOnUser,
  type ExternalAccountRow,
} from "@/lib/auth/external-identity-contract"
import { resolveCurrentUser } from "@/lib/services/auth.service"
import {
  enabledExternalProviders,
  findProfileIdByAuthUserId,
  listLinkedExternalIdentities,
} from "@/lib/services/external-identity.service"
import { createServerSupabaseClient } from "@/lib/supabase/server"

import { AccountsShell } from "./accounts-shell"
import { confirmExternalAccountAction, unlinkExternalAccountAction } from "./actions"

export const dynamic = "force-dynamic"

type PageModel =
  | { kind: "ready"; rows: ExternalAccountRow[] }
  | { kind: "unavailable" }

async function loadModel(): Promise<PageModel> {
  const auth = await resolveCurrentUser()
  if (!auth.user || auth.mode !== "supabase") return { kind: "unavailable" }
  const supabase = await createServerSupabaseClient()
  if (!supabase) return { kind: "unavailable" }
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) return { kind: "unavailable" }
  const profileId = await findProfileIdByAuthUserId(data.user.id)
  if (!profileId || profileId !== auth.user.id) return { kind: "unavailable" }

  const recorded = await listLinkedExternalIdentities(profileId)
  return {
    kind: "ready",
    rows: buildExternalAccountRows({
      enabled: enabledExternalProviders(),
      onUser: externalIdentitiesOnUser(data.user.identities),
      recorded,
    }),
  }
}

const dateFormatter = new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium", timeZone: "Asia/Taipei" })

function StateBadge({ row }: { row: ExternalAccountRow }) {
  if (row.state === "linked") {
    return (
      <Badge variant="secondary">
        <CheckCircle2 /> 已連結
      </Badge>
    )
  }
  if (row.state === "pending") {
    return (
      <Badge variant="outline">
        <CircleHelp /> 待確認
      </Badge>
    )
  }
  return (
    <Badge variant="outline">
      <CircleDashed /> {row.enabled ? "未連結" : "尚未開啟"}
    </Badge>
  )
}

function AccountRow({ row }: { row: ExternalAccountRow }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium">{row.label}</span>
          <StateBadge row={row} />
        </div>
        <p className="mt-1 truncate text-xs text-muted-foreground">
          {row.state === "linked"
            ? [row.displayName, row.linkedAt ? `${dateFormatter.format(new Date(row.linkedAt))} 連結` : null].filter(Boolean).join(" · ")
            : row.state === "pending"
              ? `${row.displayName ?? "這個帳號"} 已掛在你的登入身分上，確認是你的才能用來登入。`
              : row.enabled
                ? "連結後可以用它登入，之後 AI 也能在這個平台認出你。"
                : "這個登入方式還沒有在這個環境開啟。"}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {row.state === "pending" ? (
          <form action={confirmExternalAccountAction}>
            <input type="hidden" name="provider" value={row.provider} />
            <Button size="sm" type="submit">
              <CheckCircle2 /> 確認是我的
            </Button>
          </form>
        ) : null}
        {row.state === "none" ? (
          row.enabled ? (
            <Button size="sm" render={<Link href={`/auth/link/${row.provider}`} prefetch={false} />}>
              <Link2 /> 連結
            </Button>
          ) : (
            <Button size="sm" disabled>
              <Link2 /> 連結
            </Button>
          )
        ) : (
          <form action={unlinkExternalAccountAction}>
            <input type="hidden" name="provider" value={row.provider} />
            <Button size="sm" variant="outline" type="submit">
              <Unlink /> 解除連結
            </Button>
          </form>
        )}
      </div>
    </li>
  )
}

export default async function SettingsAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>
}) {
  const [{ status: rawStatus }, model] = await Promise.all([searchParams, loadModel()])
  const status = Array.isArray(rawStatus) ? rawStatus[0] : rawStatus
  const message = status ? EXTERNAL_STATUS_MESSAGES[status] : undefined

  return (
    <AccountsShell>
      <div className="flex w-full max-w-2xl flex-col gap-4">
        {message ? (
          <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">
            {message}
          </p>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>LINE、Telegram、Discord</CardTitle>
            <CardDescription>先用 Email 或 Google 登入才能連結；沒連結的帳號不能用來登入。</CardDescription>
          </CardHeader>
          <CardContent>
            {model.kind === "ready" ? (
              <ul className="divide-y divide-border">
                {model.rows.map((row) => (
                  <AccountRow key={row.provider} row={row} />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{EXTERNAL_STATUS_MESSAGES.link_unavailable}</p>
            )}
          </CardContent>
        </Card>
      </div>
    </AccountsShell>
  )
}
