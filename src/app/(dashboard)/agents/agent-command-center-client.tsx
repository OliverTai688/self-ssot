"use client"

import { useMemo, useState } from "react"
import {
  AlertTriangleIcon,
  BotIcon,
  CheckCircle2Icon,
  FileTextIcon,
  Loader2Icon,
  LockIcon,
  PlayCircleIcon,
  SendIcon,
  ShieldCheckIcon,
  TerminalSquareIcon,
  UsersIcon,
} from "lucide-react"

import { AppHeader } from "@/components/layout/app-header"
import { DetailDrawer } from "@/components/owneros/detail-drawer"
import { InsightRail } from "@/components/owneros/insight-rail"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useProductLanguage } from "@/lib/context/product-language-context"
import { cn } from "@/lib/utils"
import type {
  AgentCommandCenterCommandRow,
  AgentCommandCenterDryRunError,
  AgentCommandCenterDryRunProof,
  AgentCommandCenterMode,
  OwnerAgentCommandCenterContract,
} from "@/types/agent-command-center"

type LocalProposalPacket = {
  id: string
  mode: AgentCommandCenterMode
  command: AgentCommandCenterCommandRow
  participantAgentLabels: readonly string[]
  instruction: string
  state: "proposal_ready"
}

function riskVariant(riskLevel: string) {
  if (riskLevel === "CRITICAL" || riskLevel === "HIGH") {
    return "destructive" as const
  }

  return "outline" as const
}

function getModuleLabel(value: string) {
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function formatCopy(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (result, [key, value]) => result.replaceAll(`{${key}}`, String(value)),
    template
  )
}

export function AgentCommandCenterHeader() {
  const { copy } = useProductLanguage()

  return <AppHeader title={copy.agents.title} description={copy.agents.description} />
}

export function AgentCommandCenterBlocked() {
  const { copy } = useProductLanguage()

  return (
    <section className="rounded-lg border bg-background p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{copy.agents.accessBlocked.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {copy.agents.accessBlocked.description}
          </p>
        </div>
        <Badge variant="outline">{copy.agents.accessBlocked.badge}</Badge>
      </div>
    </section>
  )
}

export function AgentCommandCenterClient({
  contract,
}: {
  contract: OwnerAgentCommandCenterContract
}) {
  const { copy } = useProductLanguage()
  const agentsCopy = copy.agents
  const [mode, setMode] = useState<AgentCommandCenterMode>(contract.defaultMode)
  const [selectedCommandId, setSelectedCommandId] = useState(contract.commands[0]?.operationId ?? "")
  const [selectedGroupId, setSelectedGroupId] = useState(contract.groups[0]?.id ?? "")
  const [instruction, setInstruction] = useState(contract.defaultInstruction)
  const [proposal, setProposal] = useState<LocalProposalPacket | null>(null)
  const [dryRunProof, setDryRunProof] = useState<AgentCommandCenterDryRunProof | null>(null)
  const [dryRunError, setDryRunError] = useState<AgentCommandCenterDryRunError | null>(null)
  const [dryRunPending, setDryRunPending] = useState(false)

  const selectedGroup = useMemo(
    () => contract.groups.find((group) => group.id === selectedGroupId) ?? contract.groups[0],
    [contract.groups, selectedGroupId]
  )

  const visibleCommands = useMemo(() => {
    if (mode === "single_agent" || !selectedGroup) {
      return contract.commands
    }

    return contract.commands.filter((command) =>
      selectedGroup.recommendedOperationIds.includes(command.operationId)
    )
  }, [contract.commands, mode, selectedGroup])

  const selectedCommand = useMemo(() => {
    return (
      visibleCommands.find((command) => command.operationId === selectedCommandId) ??
      visibleCommands[0] ??
      contract.commands[0]
    )
  }, [contract.commands, selectedCommandId, visibleCommands])

  const participantAgentLabels =
    mode === "group_agent" && selectedGroup
      ? selectedGroup.participantAgentLabels
      : selectedCommand?.participantAgentLabels ?? []

  function resetDryRunProof() {
    setDryRunProof(null)
    setDryRunError(null)
  }

  function createProposalPacket() {
    if (!selectedCommand) {
      return
    }

    setProposal({
      id: `local-proposal-${selectedCommand.operationId}`,
      mode,
      command: selectedCommand,
      participantAgentLabels,
      instruction: instruction.trim() || contract.defaultInstruction,
      state: "proposal_ready",
    })
  }

  async function runProtectedDryRun() {
    if (!selectedCommand || dryRunPending) {
      return
    }

    setDryRunPending(true)
    resetDryRunProof()

    const clientRequestId = `agent-command-center-${Date.now()}-${selectedCommand.operationId.replace(
      /[^a-z0-9.-]/gi,
      "-"
    )}`

    try {
      const response = await fetch(selectedCommand.httpDryRun.path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          operationId: selectedCommand.httpDryRun.operationId,
          mode: selectedCommand.httpDryRun.mode,
          agentLabel: selectedCommand.ownerAgent,
          targetModule: selectedCommand.httpDryRun.targetModule,
          requestedChecks: ["agent-command-center-proof-panel", mode],
          clientRequestId,
        }),
      })
      const payload = (await response.json().catch(() => null)) as
        | AgentCommandCenterDryRunProof
        | AgentCommandCenterDryRunError
        | null

      if (!response.ok) {
        const errorPayload = payload as AgentCommandCenterDryRunError | null
        setDryRunError({
          error: errorPayload?.error ?? agentsCopy.dryRun.errors.rejected,
          code: errorPayload?.code ?? `http_${response.status}`,
          allowedMethods: errorPayload?.allowedMethods,
          allowedOperations: errorPayload?.allowedOperations,
          nextAction:
            errorPayload?.nextAction ??
            agentsCopy.dryRun.errors.rejectedNextAction,
        })
        return
      }

      if (!payload || !("selectedOperation" in payload)) {
        setDryRunError({
          error: agentsCopy.dryRun.errors.unexpectedPayload,
          code: "unexpected_dry_run_payload",
          nextAction: agentsCopy.dryRun.errors.unexpectedNextAction,
        })
        return
      }

      setDryRunProof(payload)
    } catch {
      setDryRunError({
        error: agentsCopy.dryRun.errors.clientFailed,
        code: "client_request_failed",
        nextAction: agentsCopy.dryRun.errors.clientFailedNextAction,
      })
    } finally {
      setDryRunPending(false)
    }
  }

  return (
    <div className="space-y-6" data-owneros-surface="OWNEROS-UI-006-AGENTS-SURFACE">
      <section
        className="flex flex-wrap items-center justify-between gap-3 border-y bg-background py-4"
        data-owneros-slot="identity-mode-strip attention-header command-bar manual-ops-handoff"
      >
        <InsightRail
          items={[
            {
              label: agentsCopy.surface.operations,
              value: formatCopy(agentsCopy.surface.operationsValueTemplate, { count: contract.summary.operationCount }),
            },
            {
              label: agentsCopy.surface.groups,
              value: formatCopy(agentsCopy.surface.groupsValueTemplate, { count: contract.summary.groupCount }),
            },
          ]}
          className="flex-1"
        />
        <DetailDrawer title={agentsCopy.surface.heading} description={agentsCopy.surface.description}>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="secondary">{agentsCopy.surface.badges.protectedOwnerOnly}</Badge>
              <Badge variant="outline">{agentsCopy.surface.badges.dryRunOnly}</Badge>
              <Badge variant="outline">{agentsCopy.surface.badges.proposalOnly}</Badge>
              <Badge variant="outline">{agentsCopy.surface.badges.externalRegisterableFalse}</Badge>
            </div>
            <div className="grid gap-2 text-xs">
              {[
                agentsCopy.surface.readinessSteps.proposalPacket,
                agentsCopy.surface.readinessSteps.protectedDryRun,
                agentsCopy.surface.readinessSteps.cliParity,
                agentsCopy.surface.readinessSteps.auditReadiness,
              ].map((label) => (
                <div key={label} className="flex items-center gap-2 rounded-lg border bg-muted/20 px-3 py-2">
                  <CheckCircle2Icon className="size-4 shrink-0 text-emerald-600" />
                  <span className="font-medium">{label}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
              <Badge variant="outline">{agentsCopy.surface.safetyBadges.noExecuteMode}</Badge>
              <Badge variant="outline">{agentsCopy.surface.safetyBadges.noProviderCall}</Badge>
              <Badge variant="outline">{agentsCopy.surface.safetyBadges.noDbWrite}</Badge>
              <Badge variant="outline">{agentsCopy.surface.safetyBadges.noExternalRuntime}</Badge>
            </div>
          </div>
        </DetailDrawer>
      </section>

      <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)_360px]">
        <section className="rounded-lg border bg-background" data-owneros-slot="resource-index operation-selection">
          <div className="border-b p-3">
            <div className="flex items-center gap-2">
              <BotIcon className="size-4 text-primary" />
              <h2 className="text-sm font-semibold">{agentsCopy.commandRoute.title}</h2>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg border bg-muted/30 p-1">
              {contract.modes.map((item) => {
                const active = item.id === mode
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMode(item.id)
                      setProposal(null)
                      resetDryRunProof()
                    }}
                    className={cn(
                      "rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                      active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {item.label}
                  </button>
                )
              })}
            </div>
          </div>

          {mode === "group_agent" && selectedGroup && (
            <div className="border-b p-3">
              <p className="text-xs font-medium uppercase text-muted-foreground">{agentsCopy.commandRoute.group}</p>
              <div className="mt-2 space-y-2">
                {contract.groups.map((group) => {
                  const active = group.id === selectedGroup.id
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => {
                        setSelectedGroupId(group.id)
                        setSelectedCommandId(group.recommendedOperationIds[0] ?? selectedCommandId)
                        setProposal(null)
                        resetDryRunProof()
                      }}
                      className={cn(
                        "w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                        active ? "border-primary bg-primary/5" : "hover:bg-muted/40"
                      )}
                    >
                      <span className="block font-semibold">{group.label}</span>
                      <span className="mt-1 block text-muted-foreground">{group.description}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="max-h-[580px] overflow-y-auto p-2">
            <div className="space-y-1">
              {visibleCommands.map((command) => {
                const active = command.operationId === selectedCommand?.operationId
                return (
                  <button
                    key={command.operationId}
                    type="button"
                    onClick={() => {
                      setSelectedCommandId(command.operationId)
                      setProposal(null)
                      resetDryRunProof()
                    }}
                    className={cn(
                      "w-full rounded-lg border px-3 py-2 text-left transition-colors",
                      active ? "border-primary bg-primary/5" : "hover:bg-muted/40"
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium">{command.label}</span>
                      <Badge variant={riskVariant(command.riskLevel)}>{command.riskLevel}</Badge>
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {getModuleLabel(command.moduleKey)} / {command.ownerAgent}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        <main className="rounded-lg border bg-background" data-owneros-slot="detail-pane">
          <div className="border-b p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">{selectedCommand?.label}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{selectedCommand?.operationId}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedCommand && (
                  <>
                    <Badge variant="outline">{getModuleLabel(selectedCommand.moduleKey)}</Badge>
                    <Badge variant={selectedCommand.approvalRequired ? "destructive" : "secondary"}>
                      {selectedCommand.approvalLevel}
                    </Badge>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-5 p-4">
            <div>
              <label htmlFor="agent-instruction" className="text-sm font-medium">
                {agentsCopy.detail.ownerInstruction}
              </label>
              <Textarea
                id="agent-instruction"
                className="mt-2 min-h-32"
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
              />
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border p-3">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <UsersIcon className="size-4 text-primary" />
                  {agentsCopy.detail.participants}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {participantAgentLabels.map((label) => (
                    <Badge key={label} variant="outline">
                      {label}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border p-3">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <ShieldCheckIcon className="size-4 text-primary" />
                  {agentsCopy.detail.boundaries}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge variant="secondary">{agentsCopy.detail.boundaryBadges.proposalOnly}</Badge>
                  <Badge variant="outline">{agentsCopy.detail.boundaryBadges.writeBlocked}</Badge>
                  <Badge variant="outline">{agentsCopy.detail.boundaryBadges.externalFalse}</Badge>
                  <Badge variant="outline">{selectedCommand?.lifecycleState}</Badge>
                </div>
              </div>
            </div>

            {selectedCommand && (
              <div className="grid gap-3 lg:grid-cols-2">
                <div>
                  <h3 className="text-sm font-semibold">{agentsCopy.detail.proposalOutputs}</h3>
                  <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
                    {selectedCommand.proposalOutputs.map((output) => (
                      <li key={output} className="flex gap-2">
                        <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                        <span>{output}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-sm font-semibold">{agentsCopy.detail.blockedActions}</h3>
                  <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
                    {selectedCommand.blockedActions.map((action) => (
                      <li key={action} className="flex gap-2">
                        <LockIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
                        <span>{action}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <div className="text-xs text-muted-foreground">
                {agentsCopy.detail.footerNotice}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={runProtectedDryRun}
                  disabled={!selectedCommand || dryRunPending}
                >
                  {dryRunPending ? (
                    <Loader2Icon className="size-4 animate-spin" />
                  ) : (
                    <PlayCircleIcon className="size-4" />
                  )}
                  {dryRunPending ? agentsCopy.detail.runningDryRun : agentsCopy.detail.runDryRun}
                </Button>
                <Button type="button" onClick={createProposalPacket} disabled={!selectedCommand}>
                  <SendIcon className="size-4" />
                  {agentsCopy.detail.createProposalPacket}
                </Button>
              </div>
            </div>
          </div>
        </main>

        <aside className="space-y-4">
          <section className="rounded-lg border bg-background p-4" data-owneros-slot="agent-proposal-pane proposal-review">
            <div className="flex items-center gap-2">
              <FileTextIcon className="size-4 text-primary" />
              <h2 className="text-sm font-semibold">{agentsCopy.proposal.title}</h2>
            </div>

            {proposal ? (
              <div className="mt-4 space-y-4 text-sm">
                <div>
                  <p className="text-xs font-medium uppercase text-muted-foreground">{agentsCopy.proposal.state}</p>
                  <p className="mt-1 font-semibold">{proposal.state}</p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase text-muted-foreground">{agentsCopy.proposal.instruction}</p>
                  <p className="mt-1 rounded-lg border bg-muted/30 p-3 text-muted-foreground">
                    {proposal.instruction}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase text-muted-foreground">{agentsCopy.proposal.participants}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {proposal.participantAgentLabels.map((label) => (
                      <Badge key={label} variant="outline">
                        {label}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                  {agentsCopy.proposal.approvalRequired}:{" "}
                  {proposal.command.approvalRequired ? agentsCopy.proposal.yes : agentsCopy.proposal.no} / {agentsCopy.proposal.writeBlocked}:{" "}
                  {proposal.command.writeBlocked ? agentsCopy.proposal.yes : agentsCopy.proposal.no} / {agentsCopy.proposal.externalRegisterable}:{" "}
                  {proposal.command.externalRegisterable ? agentsCopy.proposal.yes : agentsCopy.proposal.no}
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                {agentsCopy.proposal.noPacket}
              </div>
            )}
          </section>

          {selectedCommand && (
            <section className="rounded-lg border bg-background p-4" data-owneros-slot="proof-panel">
              <div className="flex items-center gap-2">
                <PlayCircleIcon className="size-4 text-primary" />
                <h2 className="text-sm font-semibold">{agentsCopy.dryRun.title}</h2>
              </div>

              {dryRunPending && (
                <div className="mt-4 flex items-center gap-2 rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground">
                  <Loader2Icon className="size-4 animate-spin" />
                  {agentsCopy.dryRun.running}
                </div>
              )}

              {dryRunError && !dryRunPending && (
                <div className="mt-4 space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
                  <div className="flex items-center gap-2 font-semibold text-destructive">
                    <AlertTriangleIcon className="size-4" />
                    {dryRunError.code}
                  </div>
                  <p className="text-muted-foreground">{dryRunError.error}</p>
                  {dryRunError.nextAction && (
                    <p className="rounded-md border bg-background p-2 text-xs text-muted-foreground">
                      {dryRunError.nextAction}
                    </p>
                  )}
                </div>
              )}

              {dryRunProof && !dryRunPending && (
                <div className="mt-4 space-y-4 text-sm">
                  <div className="rounded-lg border bg-muted/30 p-3">
                    <p className="text-xs font-medium uppercase text-muted-foreground">{agentsCopy.dryRun.status}</p>
                    <p className="mt-1 break-words font-semibold">{dryRunProof.status}</p>
                    <p className="mt-1 break-words text-xs text-muted-foreground">
                      {dryRunProof.generatedAt} / {dryRunProof.request.clientRequestId}
                    </p>
                  </div>

                  <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">{agentsCopy.dryRun.registryReadiness}</p>
                    <p className="mt-1 break-words">
                      manifests: {dryRunProof.registrySnapshot.manifestCount} / internal:{" "}
                      {String(dryRunProof.registrySnapshot.internalDiscoverable)} / external:{" "}
                      {String(dryRunProof.registrySnapshot.externalRegisterable)} / publicDirectory:{" "}
                      {String(dryRunProof.registrySnapshot.publicDirectory)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-medium uppercase text-muted-foreground">{agentsCopy.dryRun.validation}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
                      {Object.entries({
                        operationIdKnown: dryRunProof.validation.operationIdKnown,
                        agentMatchesOperation: dryRunProof.validation.agentMatchesOperation,
                        targetMatchesOperation: dryRunProof.validation.targetMatchesOperation,
                        dryRunModeOnly: dryRunProof.validation.dryRunModeOnly,
                        internalDiscoverable: dryRunProof.validation.internalDiscoverable,
                        externalRegisterableBlocked:
                          dryRunProof.validation.externalRegisterableBlocked,
                        noPublicDirectory: dryRunProof.validation.noPublicDirectory,
                        requestSanitized: dryRunProof.validation.requestSanitized,
                      }).map(([key, value]) => (
                        <div key={key} className="rounded-md border p-2">
                          <dt className="break-words text-muted-foreground">{key}</dt>
                          <dd className="mt-1 font-semibold">{String(value)}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>

                  <div>
                    <p className="text-xs font-medium uppercase text-muted-foreground">{agentsCopy.dryRun.safety}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
                      {Object.entries({
                        writesPerformed: dryRunProof.safety.writesPerformed,
                        databaseAccessed: dryRunProof.safety.databaseAccessed,
                        providerCalled: dryRunProof.safety.providerCalled,
                        externalRegistryWrite: dryRunProof.safety.externalRegistryWrite,
                        autonomousExecution: dryRunProof.safety.autonomousExecution,
                        auditPersisted: dryRunProof.safety.auditPersisted,
                      }).map(([key, value]) => (
                        <div key={key} className="rounded-md border p-2">
                          <dt className="break-words text-muted-foreground">{key}</dt>
                          <dd className="mt-1 font-semibold">{String(value)}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>

                  <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">{dryRunProof.selectedOperation.id}</p>
                    <p className="mt-1 break-words">{dryRunProof.nextReview}</p>
                  </div>
                </div>
              )}

              {!dryRunProof && !dryRunError && !dryRunPending && (
                <div className="mt-4 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  {agentsCopy.dryRun.noProof}
                </div>
              )}
            </section>
          )}

          {selectedCommand && (
            <section className="rounded-lg border bg-background p-4" data-owneros-slot="records-audit agent-audit">
              <div className="flex items-center gap-2">
                <TerminalSquareIcon className="size-4 text-primary" />
                <h2 className="text-sm font-semibold">{agentsCopy.parity.title}</h2>
              </div>
              <div className="mt-4 space-y-3 text-xs">
                <div>
                  <p className="font-medium text-muted-foreground">{agentsCopy.parity.cli}</p>
                  <code className="mt-1 block break-words rounded-lg border bg-muted/40 p-2">
                    {selectedCommand.cliDryRunCommand}
                  </code>
                </div>
                <div>
                  <p className="font-medium text-muted-foreground">{agentsCopy.parity.http}</p>
                  <code className="mt-1 block break-words rounded-lg border bg-muted/40 p-2">
                    {selectedCommand.httpDryRun.path} / {selectedCommand.httpDryRun.operationId}
                  </code>
                </div>
              </div>
            </section>
          )}

          <section className="rounded-lg border bg-background p-4" data-owneros-slot="settings-boundaries agent-boundary">
            <div className="flex items-center gap-2">
              <ShieldCheckIcon className="size-4 text-primary" />
              <h2 className="text-sm font-semibold">{agentsCopy.safetyState.title}</h2>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
              {Object.entries(contract.safety).map(([key, value]) => (
                <div key={key} className="rounded-md border p-2">
                  <dt className="break-words text-muted-foreground">{key}</dt>
                  <dd className="mt-1 font-semibold">{String(value)}</dd>
                </div>
              ))}
            </dl>
          </section>
        </aside>
      </div>

      <section className="rounded-lg border bg-background" data-owneros-slot="module-readiness-drilldown">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <div className="flex items-center gap-2">
            <TerminalSquareIcon className="size-4 text-primary" />
            <div>
              <h2 className="text-sm font-semibold">{agentsCopy.moduleReadiness.title}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {agentsCopy.moduleReadiness.description}
              </p>
            </div>
          </div>
          <Badge variant="outline">
            {formatCopy(agentsCopy.moduleReadiness.modulesTemplate, {
              count: contract.summary.moduleReadinessCount,
            })}
          </Badge>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
            <thead className="bg-muted/40 text-muted-foreground">
              <tr>
                <th className="w-[150px] px-4 py-3 font-medium">{agentsCopy.moduleReadiness.columns.module}</th>
                <th className="w-[210px] px-4 py-3 font-medium">{agentsCopy.moduleReadiness.columns.operation}</th>
                <th className="w-[210px] px-4 py-3 font-medium">{agentsCopy.moduleReadiness.columns.agentBus}</th>
                <th className="w-[250px] px-4 py-3 font-medium">{agentsCopy.moduleReadiness.columns.cliHttp}</th>
                <th className="w-[190px] px-4 py-3 font-medium">{agentsCopy.moduleReadiness.columns.riskApproval}</th>
                <th className="w-[220px] px-4 py-3 font-medium">{agentsCopy.moduleReadiness.columns.auditRegistry}</th>
              </tr>
            </thead>
            <tbody>
              {contract.moduleReadinessRows.map((row) => (
                <tr key={row.moduleKey} className="border-t align-top">
                  <td className="px-4 py-3">
                    <p className="font-semibold">{row.moduleLabel}</p>
                    <p className="mt-1 break-words text-muted-foreground">{row.targetModule}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="break-words font-medium">{row.operationId}</p>
                    <p className="mt-1 break-words text-muted-foreground">{row.readiness.state}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium">{row.ownerAgent}</p>
                    <p className="mt-1 break-words text-muted-foreground">
                      {row.internalBus.groupLabel ?? agentsCopy.commandRoute.singleAgentRoute} / {row.lifecycleState}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {row.internalBus.participantAgentLabels.slice(0, 3).map((label) => (
                        <Badge key={label} variant="outline" className="text-[10px]">
                          {label}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <code className="block break-words rounded-md border bg-muted/30 p-2 leading-relaxed">
                      {row.cliDryRunCommand}
                    </code>
                    <code className="mt-2 block break-words rounded-md border bg-muted/30 p-2 leading-relaxed">
                      POST {row.httpDryRun.path} / {row.httpDryRun.operationId}
                    </code>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <Badge variant={riskVariant(row.riskLevel)}>{row.riskLevel}</Badge>
                      <Badge variant={row.approvalRequired ? "destructive" : "secondary"}>
                        {row.approvalLevel}
                      </Badge>
                    </div>
                    <p className="mt-2 break-words text-muted-foreground">
                      {formatCopy(agentsCopy.moduleReadiness.blockedWritesTemplate, {
                        count: row.blockedWrites.length,
                      })}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="break-words font-medium">{row.audit.eventFamily}</p>
                    <p className="mt-1 break-words text-muted-foreground">{row.audit.persistence}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Badge variant="outline">
                        {agentsCopy.proposal.externalRegisterable}:{" "}
                        {row.externalRegisterable ? agentsCopy.proposal.yes : agentsCopy.proposal.no}
                      </Badge>
                      <Badge variant="outline">
                        {agentsCopy.proposal.writeBlocked}: {row.writeBlocked ? agentsCopy.proposal.yes : agentsCopy.proposal.no}
                      </Badge>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
