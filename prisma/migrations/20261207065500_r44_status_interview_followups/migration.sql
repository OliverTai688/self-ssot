-- 新版介面第 44 輪（F 線 · RES-048 延後項；Owner 2026-12-07 #68～#71）。只新增：不改舊欄、不刪任何列或索引。
--   #68 錄音：operating_media 追加 R2 物件、上傳者、狀態、上傳者刪除（30 天內可還原，之後封存；列與 R2 檔案都不刪）。
--   #69 里程碑回顧訪談：project_milestones.completed_at（從標已達成起開 7 天）；status_interview_sessions.subject_ref；
--       status_observations.kind（weekly | milestone）。
--   #70 每月抽樣複核：status_coding_reviews（外鍵 RESTRICT，觀察刪不掉）。
--   #71 團隊狀態自評：沿用 status_answers（question_key = team），不需要新表。

-- AlterTable
ALTER TABLE "operating_media" ADD COLUMN "workspace_id" UUID,
ADD COLUMN "bucket" TEXT,
ADD COLUMN "object_key" TEXT,
ADD COLUMN "mime_type" TEXT,
ADD COLUMN "uploaded_by" TEXT,
ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ready',
ADD COLUMN "removed_at" TIMESTAMP(3),
ADD COLUMN "removed_by" TEXT;

-- AlterTable
ALTER TABLE "project_milestones" ADD COLUMN "completed_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "status_interview_sessions" ADD COLUMN "subject_ref" TEXT;

-- AlterTable
ALTER TABLE "status_observations" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'weekly';

-- CreateTable
CREATE TABLE "status_coding_reviews" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "observation_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "verdict" TEXT,
    "correct_code" TEXT,
    "reviewer_seat" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "status_coding_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "operating_media_object_key_key" ON "operating_media"("object_key");

-- CreateIndex
CREATE UNIQUE INDEX "status_coding_reviews_month_obs_key" ON "status_coding_reviews"("workspace_id", "month", "observation_id");

-- CreateIndex
CREATE INDEX "status_coding_reviews_month_idx" ON "status_coding_reviews"("workspace_id", "month");

-- AddForeignKey
ALTER TABLE "status_coding_reviews" ADD CONSTRAINT "status_coding_reviews_observation_id_fkey" FOREIGN KEY ("observation_id") REFERENCES "status_observations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- #74／#75／#76 看著題目錄音回答＋狀態更新建議。錄音與建議都外鍵 RESTRICT（沒有刪除路徑）。

-- CreateTable
CREATE TABLE "status_answer_recordings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "seat" TEXT NOT NULL,
    "session_id" UUID NOT NULL,
    "question_key" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "bucket" TEXT NOT NULL,
    "object_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'uploading',
    "archive_after" TIMESTAMP(3) NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "status_answer_recordings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "status_suggestions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "seat" TEXT NOT NULL,
    "session_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "target_ref" TEXT NOT NULL,
    "target_label" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "health" TEXT,
    "source" JSONB NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "applied_text" TEXT,
    "applied_note_ref" TEXT,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "status_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "status_answer_recordings_object_key_key" ON "status_answer_recordings"("object_key");

-- CreateIndex
CREATE UNIQUE INDEX "status_answer_recordings_seq_key" ON "status_answer_recordings"("session_id", "question_key", "seq");

-- CreateIndex
CREATE INDEX "status_suggestions_seat_state_idx" ON "status_suggestions"("workspace_id", "seat", "state");

-- AddForeignKey
ALTER TABLE "status_answer_recordings" ADD CONSTRAINT "status_answer_recordings_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "status_interview_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "status_suggestions" ADD CONSTRAINT "status_suggestions_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "status_interview_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
