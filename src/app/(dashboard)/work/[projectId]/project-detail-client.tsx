"use client"

import * as React from "react"
import { AlertTriangleIcon, CheckCircle2Icon, ClockIcon, EyeIcon, PackageIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { AppHeader } from "@/components/layout/app-header"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TaskList } from "@/components/work/task/task-list"
import { NoteTimeline } from "@/components/work/note/note-timeline"
import { DeliverableTree } from "@/components/work/deliverable/deliverable-tree"
import { ShareLinkButton } from "@/components/work/share/share-link-button"

import type { Project, ProjectTask, ProjectNote, ProjectDeliverable } from "@/types/work"
import { useProductLanguage } from "@/lib/context/product-language-context"

function formatCopy(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (formatted, [key, value]) =>
      formatted.replaceAll(`{${key}}`, String(value)),
    template,
  )
}

// ─── Client Tab ───────────────────────────────────────────────────────────────

function ClientTab({
  project,
  clientTasks,
  clientDeliverables,
}: {
  project: Project
  clientTasks: ProjectTask[]
  clientDeliverables: ProjectDeliverable[]
}) {
  const { copy } = useProductLanguage()
  const detailCopy = copy.work.projectDetail
  const taskCopy = copy.work.tasks
  const deliverableCopy = copy.work.deliverables
  const clientPortalShareReady = project.visibility === "client_shared" && Boolean(project.clientToken)

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">{detailCopy.clientTab.shareSettings}</h3>
          <Badge variant="outline" className="text-[10px]">
            {project.visibility === "client_shared"
              ? detailCopy.clientTab.clientShared
              : detailCopy.clientTab.internal}
          </Badge>
        </div>
        {clientPortalShareReady && <ShareLinkButton token={project.clientToken} />}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <EyeIcon className="size-3.5 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{detailCopy.clientTab.clientTasks}</h3>
          <span className="text-xs text-muted-foreground">({clientTasks.length})</span>
        </div>
        {clientTasks.length === 0 ? (
          <p className="text-xs text-muted-foreground">{detailCopy.clientTab.noClientTasks}</p>
        ) : (
          <div className="divide-y divide-border rounded-lg border border-border">
            {clientTasks.map((t) => (
              <div key={t.id} className="flex items-center gap-2 px-3 py-2">
                <CheckCircle2Icon className={cn("size-4 shrink-0", t.status === "done" ? "text-foreground" : "text-muted-foreground/40")} />
                <span className={cn("text-sm flex-1", t.status === "done" && "line-through text-muted-foreground")}>{t.title}</span>
                <Badge variant="outline" className="text-[10px]">
                  {taskCopy.statuses[t.status]}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <PackageIcon className="size-3.5 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{detailCopy.clientTab.clientDeliverables}</h3>
          <span className="text-xs text-muted-foreground">({clientDeliverables.length})</span>
        </div>
        {clientDeliverables.length === 0 ? (
          <p className="text-xs text-muted-foreground">{detailCopy.clientTab.noClientDeliverables}</p>
        ) : (
          <div className="divide-y divide-border rounded-lg border border-border">
            {clientDeliverables.map((d) => (
              <div key={d.id} className="flex items-center gap-2 px-3 py-2">
                <span className="text-sm flex-1">{d.title}</span>
                <Badge variant="outline" className="text-[10px]">
                  {deliverableCopy.statuses[d.status]}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ProjectDetailClient({
  project,
  initialTasks,
  initialNotes,
  initialDeliverables,
}: {
  project: Project
  initialTasks: ProjectTask[]
  initialNotes: ProjectNote[]
  initialDeliverables: ProjectDeliverable[]
}) {
  const { copy } = useProductLanguage()
  const detailCopy = copy.work.projectDetail
  const projectId = project.id

  const clientTasks = initialTasks.filter((t) => t.visibility === "client_visible")
  const clientDeliverables = initialDeliverables.filter((d) => d.visibility === "client_visible")

  const [tab, setTab] = React.useState("work")
  const [nowMs] = React.useState(() => Date.now())

  const daysLeft = project.dueAt
    ? Math.ceil((new Date(project.dueAt).getTime() - nowMs) / 86400000)
    : null

  const phaseLabel =
    detailCopy.phases[project.phase as keyof typeof detailCopy.phases] ?? project.phase
  const healthLabel = detailCopy.health[project.health]

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <AppHeader title={project.name} description={project.clientName} />

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-6 py-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="text-xs">
              {phaseLabel}
            </Badge>
            <Badge
              variant="outline"
              className={cn("text-xs", project.health === "risk" && "border-destructive/40 text-destructive")}
            >
              {project.health === "risk" && <AlertTriangleIcon className="size-3 mr-1" />}
              {healthLabel}
            </Badge>
            <span className="text-xs tabular-nums text-muted-foreground">
              {project.tasksDone}/{project.tasksTotal}
            </span>
            {daysLeft !== null && (
              <span className={cn(
                "flex items-center gap-1 text-xs",
                daysLeft < 0 ? "text-destructive" : "text-muted-foreground"
              )}>
                <ClockIcon className="size-3" />
                {daysLeft < 0
                  ? formatCopy(detailCopy.page.dueOverdueTemplate, {
                      count: Math.abs(daysLeft),
                    })
                  : daysLeft === 0
                    ? detailCopy.page.dueToday
                    : formatCopy(detailCopy.page.dueInTemplate, {
                        count: daysLeft,
                      })}
              </span>
            )}
          </div>

          <Tabs value={tab} onValueChange={setTab}>
            <TabsList variant="line" className="w-full justify-start">
              <TabsTrigger value="work" className="text-sm">
                {detailCopy.page.tabs.work}
              </TabsTrigger>
              <TabsTrigger value="client" className="text-sm">
                {detailCopy.page.tabs.client}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="work" className="flex flex-col gap-8 pt-4">
              <section className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-muted-foreground">
                  {detailCopy.page.sections.tasks}
                </h3>
                <TaskList initialTasks={initialTasks} projectId={projectId} />
              </section>

              <section className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-muted-foreground">
                  {detailCopy.page.sections.notes}
                </h3>
                <NoteTimeline initialNotes={initialNotes} projectId={projectId} />
              </section>

              <section className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-muted-foreground">
                  {detailCopy.page.sections.deliverables}
                </h3>
                <DeliverableTree initialDeliverables={initialDeliverables} projectId={projectId} />
              </section>
            </TabsContent>

            <TabsContent value="client" className="pt-4">
              <ClientTab
                project={project}
                clientTasks={clientTasks}
                clientDeliverables={clientDeliverables}
              />
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  )
}
