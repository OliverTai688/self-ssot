"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangleIcon, BriefcaseIcon, LockIcon, UsersIcon } from "lucide-react"

import { AppHeader } from "@/components/layout/app-header"
import { ProjectCard } from "@/components/work/project/project-card"
import { ProjectFilterBar } from "@/components/work/project/project-filter-bar"
import { AddProjectDialog } from "@/components/work/project/add-project-dialog"
import {
  acceptTeamWorkspaceInvitation,
  createTeamWorkspaceInvitation,
  revokeTeamWorkspaceInvitation,
} from "@/app/actions/team-workspace-invitation"
import { CreateTeamWorkspaceDialog } from "@/components/work/workspace/create-team-workspace-dialog"
import {
  TeamCollaborationSheet,
  WorkspaceInvitationAcceptanceCard,
  type InvitationActionState,
  type InvitationFormAction,
  type TeamCollaborationPanelViewModel,
} from "@/components/work/workspace/team-collaboration-sheet"
import { useProductLanguage } from "@/lib/context/product-language-context"
import { cn } from "@/lib/utils"
import type { ProjectStatus } from "@/types/work"
import type { WorkspaceProjectIndexDto } from "@/types/workspace-project-index"
import {
  INITIAL_ACCEPT_TEAM_WORKSPACE_INVITATION_ACTION_STATE,
  INITIAL_CREATE_TEAM_WORKSPACE_INVITATION_ACTION_STATE,
  INITIAL_REVOKE_TEAM_WORKSPACE_INVITATION_ACTION_STATE,
  type AcceptTeamWorkspaceInvitationActionState,
  type CreateTeamWorkspaceInvitationActionState,
  type RevokeTeamWorkspaceInvitationActionState,
  type TeamWorkspaceInvitationFieldErrors,
} from "@/types/team-workspace-invitation"

type StatusFilter = ProjectStatus | "all"
type SortKey = "updatedAt" | "dueAt" | "name"

type ProjectIndexItem = WorkspaceProjectIndexDto["projects"][number]

function sortProjects(projects: ProjectIndexItem[], key: SortKey) {
  return [...projects].sort((a, b) => {
    if (key === "name") return a.project.name.localeCompare(b.project.name, "zh-TW")
    if (key === "dueAt") {
      if (!a.project.dueAt && !b.project.dueAt) return 0
      if (!a.project.dueAt) return 1
      if (!b.project.dueAt) return -1
      return new Date(a.project.dueAt).getTime() - new Date(b.project.dueAt).getTime()
    }
    return new Date(b.project.updatedAt).getTime() - new Date(a.project.updatedAt).getTime()
  })
}

type WorkCopy = ReturnType<typeof useProductLanguage>["copy"]["work"]

function toUiFieldErrors(fieldErrors?: TeamWorkspaceInvitationFieldErrors) {
  if (!fieldErrors) return undefined
  return {
    email: fieldErrors.email,
    workspaceRole: fieldErrors.workspaceRole,
    projectId: fieldErrors.projectId,
    projectRole: fieldErrors.projectRole,
    token: fieldErrors.token,
  }
}

function toUiFailureState(
  state:
    | Exclude<CreateTeamWorkspaceInvitationActionState, { status: "success" }>
    | Exclude<RevokeTeamWorkspaceInvitationActionState, { status: "success" }>
    | Exclude<AcceptTeamWorkspaceInvitationActionState, { status: "success" }>,
): InvitationActionState {
  return {
    status: state.status,
    code: state.code,
    message: state.message || null,
    fieldErrors: toUiFieldErrors(state.fieldErrors),
  }
}

function toUiCreateState(
  state: CreateTeamWorkspaceInvitationActionState,
  workspaceName: string,
): InvitationActionState {
  if (state.status !== "success") return toUiFailureState(state)

  return {
    status: "success",
    code: state.code,
    message: state.message,
    handoff: state.acceptanceUrl
      ? {
          invitationId: state.invitation.id,
          recipientEmail: state.invitation.normalizedEmail,
          workspaceName,
          workspaceRole: state.invitation.workspaceRole,
          project: state.invitation.project
            ? {
                name: state.invitation.project.name,
                role: state.invitation.project.role,
              }
            : null,
          expiresAtLabel: new Intl.DateTimeFormat("zh-TW", {
            dateStyle: "medium",
            timeStyle: "short",
          }).format(new Date(state.invitation.expiresAt)),
          acceptanceUrl: state.acceptanceUrl,
          deliveryMode: "MANUAL_EMAIL_LINK",
          deliveryStatus: "AWAITING_MANUAL_SEND",
        }
      : undefined,
  }
}

function toUiRevokeState(
  state: RevokeTeamWorkspaceInvitationActionState,
): InvitationActionState {
  if (state.status !== "success") return toUiFailureState(state)
  return {
    status: "success",
    code: state.code,
    message: state.message,
  }
}

function toUiAcceptState(
  state: AcceptTeamWorkspaceInvitationActionState,
  joinedTeamName: string,
): InvitationActionState {
  if (state.status !== "success") return toUiFailureState(state)
  return {
    status: "success",
    code: state.code,
    message: state.message,
    workspace: {
      id: state.workspaceId,
      name: joinedTeamName,
      href: state.workspaceHref,
    },
  }
}

function WorkspaceNotice({
  notice,
  labels,
}: Pick<WorkspaceProjectIndexDto, "notice"> & {
  labels: WorkCopy["workspace"]["notice"]
}) {
  if (!notice) return null

  const message = labels[notice]

  return (
    <div className="flex items-center gap-2 rounded-lg border border-border px-3.5 py-2.5 text-xs text-muted-foreground">
      <AlertTriangleIcon className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">{message.title}</span>
    </div>
  )
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function WorkClient({
  initialIndex,
  initialTeamCollaboration,
  initialInvitationToken,
}: {
  initialIndex: WorkspaceProjectIndexDto
  initialTeamCollaboration: TeamCollaborationPanelViewModel | null
  initialInvitationToken: string | null
}) {
  const { copy } = useProductLanguage()
  const workCopy = copy.work
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all")
  const [sortKey, setSortKey] = React.useState<SortKey>("updatedAt")

  const filtered = initialIndex.projects.filter(
    ({ project }) => statusFilter === "all" || project.status === statusFilter
  )
  const sorted = sortProjects(filtered, sortKey)
  const selectedWorkspace = initialIndex.selectedWorkspace
  const hasWorkspaceAccess = initialIndex.state === "ready" || initialIndex.state === "empty"
  const isUnavailable = initialIndex.state === "unavailable"
  const isForbidden = initialIndex.state === "not_found_or_forbidden"
  const inviteAction = React.useCallback<InvitationFormAction>(
    async (_previousState, formData) => {
      const state = await createTeamWorkspaceInvitation(
        INITIAL_CREATE_TEAM_WORKSPACE_INVITATION_ACTION_STATE,
        formData,
      )
      return toUiCreateState(
        state,
        initialTeamCollaboration?.workspaceName ?? workCopy.workspace.fallbackTeamName,
      )
    },
    [initialTeamCollaboration?.workspaceName, workCopy.workspace.fallbackTeamName],
  )
  const revokeAction = React.useCallback<InvitationFormAction>(
    async (_previousState, formData) => {
      const state = await revokeTeamWorkspaceInvitation(
        INITIAL_REVOKE_TEAM_WORKSPACE_INVITATION_ACTION_STATE,
        formData,
      )
      return toUiRevokeState(state)
    },
    [],
  )
  const acceptAction = React.useCallback<InvitationFormAction>(
    async (_previousState, formData) => {
      const state = await acceptTeamWorkspaceInvitation(
        INITIAL_ACCEPT_TEAM_WORKSPACE_INVITATION_ACTION_STATE,
        formData,
      )
      return toUiAcceptState(state, workCopy.workspace.joinedTeamName)
    },
    [workCopy.workspace.joinedTeamName],
  )

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <AppHeader
        title={workCopy.title}
        actions={
          <>
            {selectedWorkspace?.type === "PERSONAL" && (
              <CreateTeamWorkspaceDialog readiness={initialIndex.teamWorkspaceCreation} />
            )}
            {selectedWorkspace?.type === "TEAM" && initialTeamCollaboration && (
              <TeamCollaborationSheet
                model={initialTeamCollaboration}
                inviteAction={inviteAction}
                revokeAction={revokeAction}
              />
            )}
            {initialIndex.canUseLegacyPersonalWrites && <AddProjectDialog />}
          </>
        }
      />

      <main className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-5">
          {initialInvitationToken && (
            <WorkspaceInvitationAcceptanceCard token={initialInvitationToken} action={acceptAction} />
          )}

          {initialIndex.workspaces.length > 1 && (
            <nav className="flex gap-1 overflow-x-auto border-b border-border" aria-label={workCopy.workspace.navAriaLabel}>
              {initialIndex.workspaces.map((workspace) => (
                <Link
                  key={workspace.id}
                  href={{ pathname: "/work", query: { workspace: workspace.id } }}
                  aria-current={workspace.isSelected ? "page" : undefined}
                  className={cn(
                    "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition-colors",
                    workspace.isSelected
                      ? "border-foreground font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {workspace.type === "PERSONAL" ? (
                    <BriefcaseIcon className="size-3.5 shrink-0" />
                  ) : (
                    <UsersIcon className="size-3.5 shrink-0" />
                  )}
                  <span className="truncate">
                    {workspace.type === "PERSONAL" ? workCopy.workspace.personal : workspace.name}
                  </span>
                  <span className="text-xs tabular-nums text-muted-foreground">{workspace.projectCount}</span>
                </Link>
              ))}
            </nav>
          )}

          <WorkspaceNotice notice={initialIndex.notice} labels={workCopy.workspace.notice} />

          {(isUnavailable || isForbidden) && (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-6 py-10 text-center">
              <LockIcon className="size-5 text-muted-foreground/40" />
              <p className="text-sm font-medium">
                {isForbidden ? workCopy.workspace.forbiddenTitle : workCopy.workspace.unavailableTitle}
              </p>
            </div>
          )}

          {hasWorkspaceAccess && (
            <>
              <ProjectFilterBar
                statusFilter={statusFilter}
                sortKey={sortKey}
                onStatusChange={setStatusFilter}
                onSortChange={setSortKey}
              />

              {sorted.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
                  {initialIndex.projects.length === 0
                    ? selectedWorkspace?.type === "TEAM"
                      ? workCopy.projectList.emptyTeam
                      : workCopy.projectList.emptyPersonal
                    : workCopy.projectList.emptyFiltered}
                </p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {sorted.map((item) => (
                    <ProjectCard
                      key={item.project.id}
                      project={item.project}
                      detailHref={item.detailHref}
                      projectRole={item.projectRole}
                      accessSource={item.accessSource}
                      isReadOnly={item.workspaceType === "TEAM" && item.isReadOnly}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  )
}
