-- 新版介面第 23 輪（PLN-077 · RES-048 ITV-1；Owner #31 只新增、RES-048 Q4／Q5）
-- 實況訪談四張表。只新增，不改舊表。原文一直保留：status_answers 不提供刪除（外鍵 RESTRICT），90 天後只標 archived_at。

-- CreateTable
CREATE TABLE "status_interview_templates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'weekly',
    "version" INTEGER NOT NULL,
    "questions" JSONB NOT NULL,
    "codebook" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "status_interview_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "status_interview_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "seat" TEXT NOT NULL,
    "project_id" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'weekly',
    "week" TEXT NOT NULL,
    "template_version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "opens_at" TIMESTAMP(3) NOT NULL,
    "closes_at" TIMESTAMP(3) NOT NULL,
    "answered_at" TIMESTAMP(3),
    "coded_at" TIMESTAMP(3),
    "usage" JSONB NOT NULL DEFAULT '[]',
    "client_refs" JSONB NOT NULL DEFAULT '[]',
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "status_interview_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "status_answers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "question_key" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "followups" JSONB NOT NULL DEFAULT '[]',
    "archive_after" TIMESTAMP(3) NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "status_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "status_observations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "seat" TEXT NOT NULL,
    "session_id" UUID,
    "project_id" TEXT,
    "item_ref" TEXT,
    "item_label" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "quotes" JSONB NOT NULL DEFAULT '[]',
    "strength" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION,
    "person_state" TEXT NOT NULL DEFAULT 'pending',
    "person_text" TEXT,
    "week" TEXT NOT NULL,
    "observed_on" TEXT NOT NULL,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "status_observations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "status_interview_templates_version_key" ON "status_interview_templates"("workspace_id", "kind", "version");

-- CreateIndex
CREATE INDEX "status_interview_sessions_week_idx" ON "status_interview_sessions"("workspace_id", "week");

-- CreateIndex
CREATE UNIQUE INDEX "status_interview_sessions_seat_week_key" ON "status_interview_sessions"("workspace_id", "seat", "kind", "week");

-- CreateIndex
CREATE INDEX "status_answers_archive_after_idx" ON "status_answers"("archive_after");

-- CreateIndex
CREATE UNIQUE INDEX "status_answers_session_question_key" ON "status_answers"("session_id", "question_key");

-- CreateIndex
CREATE INDEX "status_observations_seat_week_idx" ON "status_observations"("workspace_id", "seat", "week");

-- CreateIndex
CREATE INDEX "status_observations_week_state_idx" ON "status_observations"("workspace_id", "week", "person_state");

-- AddForeignKey
ALTER TABLE "status_answers" ADD CONSTRAINT "status_answers_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "status_interview_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "status_observations" ADD CONSTRAINT "status_observations_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "status_interview_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

