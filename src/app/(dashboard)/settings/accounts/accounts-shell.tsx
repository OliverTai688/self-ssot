"use client"

import type * as React from "react"

import { settingsNavItems } from "@/components/owneros/control-plane-nav"
import { ControlPlaneShell } from "@/components/owneros/control-plane-shell"

/** 設定頁共用的左側選單外框。選單項目帶 lucide 圖示（函式），只能在 client 這邊組。 */
export function AccountsShell({ children }: { children: React.ReactNode }) {
  return (
    <ControlPlaneShell
      title="連結的帳號"
      description="連結 LINE、Telegram、Discord，之後可以用它們登入。"
      navItems={settingsNavItems}
      activeHref="/settings/accounts"
    >
      {children}
    </ControlPlaneShell>
  )
}
