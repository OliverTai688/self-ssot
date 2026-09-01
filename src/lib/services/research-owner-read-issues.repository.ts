import "server-only"

import type { Prisma, PrismaClient } from "@prisma/client"

import {
  mapAuthorizedResearchIssueRowToDto,
  mapAuthorizedResearchIssueRowsToDtos,
  type ResearchOwnerReadIssueReadDto,
} from "@/lib/services/research-owner-read-issues-adapter.service"

export const RESEARCH_OWNER_READ_ISSUES_DISPOSABLE_ADAPTER_TASK_ID =
  "RESEARCH-BFF-018-RESEARCH-OWNER-READ-ISSUES-DISPOSABLE-ADAPTER-PROOF"

export const RESEARCH_OWNER_READ_ISSUES_DEFAULT_LIMIT = 50

export const RESEARCH_OWNER_READ_ISSUES_SELECT = {
  id: true,
  title: true,
  description: true,
  status: true,
  keywords: true,
  disciplines: true,
  regions: true,
  methodType: true,
  mainResearchQuestion: true,
  workLinkage: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: {
      sources: true,
      concepts: true,
      writingProjects: true,
    },
  },
} as const satisfies Prisma.ResearchThreadSelect

export const RESEARCH_OWNER_READ_ISSUES_ORDER_BY = [
  { updatedAt: "desc" },
  { id: "asc" },
] as const satisfies Prisma.ResearchThreadOrderByWithRelationInput[]

export type ResearchOwnerReadIssuesIdentity = {
  profileId: string
  source: "requireUser().profileId" | "disposable_proof_profile"
}

export type ResearchOwnerReadIssuesRepository = {
  listForAuthorizedOwner(input: {
    identity: ResearchOwnerReadIssuesIdentity
    limit?: number
  }): Promise<ResearchOwnerReadIssueReadDto[]>
  findForAuthorizedOwner(input: {
    identity: ResearchOwnerReadIssuesIdentity
    threadId: string
  }): Promise<ResearchOwnerReadIssueReadDto | null>
}

type ResearchOwnerReadIssuesPrisma = Pick<PrismaClient, "researchThread">

function assertUuid(value: string, label: "profile" | "thread"): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`invalid_${label}_scope`)
  }
}

function normalizeLimit(value: number | undefined): number {
  if (value === undefined) return RESEARCH_OWNER_READ_ISSUES_DEFAULT_LIMIT
  if (!Number.isInteger(value) || value < 1) throw new Error("invalid_research_issue_limit")
  return Math.min(value, RESEARCH_OWNER_READ_ISSUES_DEFAULT_LIMIT)
}

function assertIdentity(identity: ResearchOwnerReadIssuesIdentity): void {
  assertUuid(identity.profileId, "profile")
  if (
    identity.source !== "requireUser().profileId" &&
    identity.source !== "disposable_proof_profile"
  ) {
    throw new Error("invalid_research_owner_identity_source")
  }
}

export function createPrismaResearchOwnerReadIssuesRepository(
  prisma: ResearchOwnerReadIssuesPrisma,
): ResearchOwnerReadIssuesRepository {
  return {
    async listForAuthorizedOwner({ identity, limit }) {
      assertIdentity(identity)

      const rows = await prisma.researchThread.findMany({
        where: { ownerId: identity.profileId },
        select: RESEARCH_OWNER_READ_ISSUES_SELECT,
        orderBy: RESEARCH_OWNER_READ_ISSUES_ORDER_BY,
        take: normalizeLimit(limit),
      })

      return mapAuthorizedResearchIssueRowsToDtos(rows)
    },

    async findForAuthorizedOwner({ identity, threadId }) {
      assertIdentity(identity)
      assertUuid(threadId, "thread")

      const row = await prisma.researchThread.findFirst({
        where: {
          id: threadId,
          ownerId: identity.profileId,
        },
        select: RESEARCH_OWNER_READ_ISSUES_SELECT,
      })

      return row ? mapAuthorizedResearchIssueRowToDto(row) : null
    },
  }
}
