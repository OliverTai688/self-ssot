"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { BriefcaseIcon, BuildingIcon, PanelLeftIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { useProductLanguage } from "@/lib/context/product-language-context"

interface NavItem {
  id: string
  label: string
  href: string
  icon: React.ReactNode
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = "owneros-sidebar-collapsed"

export function AppSidebar({
  currentUser,
}: {
  currentUser?: { email: string; role: string }
}) {
  const pathname = usePathname()
  const { copy } = useProductLanguage()

  const [collapsed, setCollapsed] = React.useState(false)
  React.useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "1")
    } catch {
      // localStorage unavailable (e.g. private mode) — keep default expanded state
    }
  }, [])

  const toggleCollapsed = React.useCallback(() => {
    setCollapsed((current) => {
      const next = !current
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? "1" : "0")
      } catch {
        // ignore persistence failure, state still updates for this session
      }
      return next
    })
  }, [])

  const navItems: NavItem[] = [
    {
      id: "yuanzhan-operating",
      label: "圓展工作台",
      href: "/company/operating",
      icon: <BuildingIcon className="size-4" />,
    },
    {
      id: "work",
      label: copy.nav.work,
      href: "/work",
      icon: <BriefcaseIcon className="size-4" />,
    },
  ]

  const isActive = React.useCallback(
    (href: string) => pathname === href || pathname.startsWith(href + "/"),
    [pathname]
  )

  const memberInitial = currentUser?.email ? currentUser.email.charAt(0).toUpperCase() : "?"
  const memberName = currentUser?.email ? currentUser.email.split("@")[0] : null

  return (
    <aside
      className={cn(
        "flex h-full flex-col border-r bg-sidebar transition-[width] duration-200",
        collapsed ? "w-14" : "w-56"
      )}
      data-owneros-surface="OWNEROS-NAV-001-SIDEBAR"
    >
      {/* Brand */}
      <div className={cn("flex h-14 items-center border-b", collapsed ? "justify-center px-2" : "justify-between px-4")}>
        {!collapsed && (
          <span className="min-w-0 truncate font-semibold text-sm text-sidebar-foreground tracking-tight">{copy.productName}</span>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "展開側欄" : "收縮側欄"}
          title={collapsed ? "展開側欄" : "收縮側欄"}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/50 transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
        >
          <PanelLeftIcon className="size-4" />
        </button>
      </div>

      {/* Nav */}
      <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2">
        {navItems.map((item) => {
          const active = isActive(item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              title={collapsed ? item.label : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-lg py-2 text-sm transition-colors",
                collapsed ? "justify-center px-0" : "px-3",
                active
                  ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                  : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
              )}
            >
              {item.icon}
              {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
            </Link>
          )
        })}
      </nav>

      {/* Footer: member card */}
      <div className={cn("border-t", collapsed ? "p-2" : "p-3")}>
        {currentUser && (
          <div
            className={cn(
              "flex items-center gap-2 rounded-lg py-1.5",
              collapsed ? "justify-center" : "px-1"
            )}
            title={collapsed ? `${memberName ?? currentUser.email} · ${copy.productName}` : undefined}
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-[11px] font-semibold text-sidebar-accent-foreground">
              {memberInitial}
            </span>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-sidebar-foreground">{memberName ?? currentUser.email}</p>
                <p className="truncate text-[10px] text-sidebar-foreground/50">{currentUser.email}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
