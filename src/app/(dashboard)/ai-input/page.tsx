import { connection } from "next/server"

import AIInputClient from "./ai-input-client"
import { buildAIInputFormalReadinessContract } from "@/lib/services/ai-input-readiness.service"
import { loadAIInputSourceConnectionCatalog } from "@/lib/services/ai-input-source-connection-catalog.service"

export const dynamic = "force-dynamic"
// 個人 AI 的伺服器動作跟著頁面的時限：模型回答可能要一兩分鐘（personal-ai.service 在 110 秒自己收尾）
export const maxDuration = 120

export default async function AIInputPage() {
  await connection()

  const [formalReadiness, sourceConnectionCatalog] = await Promise.all([
    buildAIInputFormalReadinessContract(),
    loadAIInputSourceConnectionCatalog(),
  ])

  return (
    <AIInputClient
      formalReadiness={formalReadiness}
      sourceConnectionCatalog={sourceConnectionCatalog}
    />
  )
}
