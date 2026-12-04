import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getProjectById } from "@/app/actions/work"
import ProjectDetailClient from "./project-detail-client"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "專案" }

export default async function ProjectDetailPage({ params }: { params: Promise<{ projectId: string }> }) {
  const resolvedParams = await params
  const data = await getProjectById(resolvedParams.projectId)

  if (!data) {
    notFound()
  }

  return (
    <ProjectDetailClient
      project={data.project}
      initialTasks={data.tasks}
      initialNotes={data.notes}
      initialDeliverables={data.deliverables}
    />
  )
}
