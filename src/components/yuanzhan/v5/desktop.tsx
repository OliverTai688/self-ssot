'use client'

import { useEffect, useRef } from 'react'
import type { V5State } from '@/lib/ui-data/yuanzhan/v5-state'
import { mountV5 } from './runtime'
import { v5Styles } from './styles'
import { v5ThemeStyles } from './theme-styles'
import { COMPANY_THEME_EVENT, companyThemeBackground } from '@/lib/theme/company-theme'
import { useCompanyTheme } from '@/lib/theme/company-theme-context'


/** React owns the authenticated page lifecycle; v5 owns only this isolated DOM subtree. */
export function V5Desktop({ initialState }: { initialState: V5State }) {
  const host = useRef<HTMLDivElement>(null)
  const { theme } = useCompanyTheme()

  useEffect(() => {
    const element = host.current
    if (!element) return
    const shadow = element.shadowRoot ?? element.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = `${v5Styles}\n${v5ThemeStyles}`
    const root = document.createElement('div')
    root.className = 'v5-root'
    root.dataset.mode = initialState.mode
    shadow.replaceChildren(style, root)
    const workbench = mountV5(root, structuredClone(initialState))
    return () => { workbench.destroy(); shadow.replaceChildren() }
  }, [initialState])

  // 佈景只改 host 屬性，不重掛 v5，工作台裡的編輯狀態才不會流失。
  useEffect(() => {
    const element = host.current
    if (!element) return
    element.dataset.theme = theme
    element.style.background = companyThemeBackground(theme)
    // 讓 Shadow DOM 內以 JS 取色的圖表有機會重繪。
    element.shadowRoot?.dispatchEvent(
      new CustomEvent(COMPANY_THEME_EVENT, { detail: { theme }, bubbles: false })
    )
  }, [theme])

  // 預覽模式（不保存）不再是整條橫幅：工作台麵包屑旁的小標籤「預覽模式 · 不保存」（第 24 輪 G-14 ④）。
  return (
    <div className="flex flex-col" style={{ height: '100dvh' }}>
      {/* 柔光佈景的字體：英文 Google Sans Flex、中文 Noto Sans TC。@font-face 是整份文件共用，Shadow DOM 裡也吃得到；
          display=swap 讓字還沒到時先用系統字，不會卡住畫面（Modern Web Guidance · visually-stable-font-fallbacks）。 */}
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link
        rel="stylesheet"
        precedence="default"
        href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:wght@400..600&family=Noto+Sans+TC:wght@400;500;700&display=swap"
      />
      <div
        ref={host}
        data-yuanzhan-v5
        data-mode={initialState.mode}
        data-theme={theme}
        data-data-source={initialState.dataSource}
        style={{ flex: 1, minHeight: 0, background: companyThemeBackground(theme) }}
      />
    </div>
  )
}
