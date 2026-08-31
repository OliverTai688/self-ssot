import { buildOwnerAgentCommandCenterContract } from "@/lib/services/agent-command-center.service"
import { getCurrentUser } from "@/lib/services/auth.service"

import {
  AgentCommandCenterBlocked,
  AgentCommandCenterClient,
  AgentCommandCenterHeader,
} from "./agent-command-center-client"

export const dynamic = "force-dynamic"

export default async function AgentsPage() {
  const currentUser = await getCurrentUser()

  if (currentUser?.role !== "OWNER") {
    return (
      <div className="flex flex-col gap-6">
        <AgentCommandCenterHeader />
        <AgentCommandCenterBlocked />
      </div>
    )
  }

  const contract = buildOwnerAgentCommandCenterContract()

  return (
    <div className="flex flex-col gap-6">
      <AgentCommandCenterHeader />
      <AgentCommandCenterClient contract={contract} />
    </div>
  )
}
