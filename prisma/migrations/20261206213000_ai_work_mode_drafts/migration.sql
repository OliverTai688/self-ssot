-- 新版介面第 18 輪（PLN-077 · A-02～A-05、F-02、S-02-b；Owner #31 只新增）
-- 1. AI 對話的聊天／工作模式與工作模式連結的專案雲端資料夾（可空，舊對話＝聊天）
ALTER TABLE "operating_ai_sessions" ADD COLUMN "mode" TEXT;
ALTER TABLE "operating_ai_sessions" ADD COLUMN "project_id" UUID;
ALTER TABLE "operating_ai_sessions" ADD COLUMN "drive_folder_id" TEXT;

-- 2. AI 草擬、等人確認的東西：文件草稿、401 讀數、討論結論草稿
CREATE TABLE "operating_ai_drafts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "owner_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "session_id" UUID,
    "subject_type" TEXT,
    "subject_ref" TEXT,
    "template" TEXT,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "fields" JSONB NOT NULL DEFAULT '[]',
    "history" JSONB NOT NULL DEFAULT '[]',
    "sources" JSONB NOT NULL DEFAULT '[]',
    "usage" JSONB NOT NULL DEFAULT '[]',
    "cloud" JSONB,
    "handoff" JSONB,
    "settled_at" TIMESTAMP(3),
    "settled_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operating_ai_drafts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "operating_ai_drafts_owner_idx" ON "operating_ai_drafts"("workspace_id", "owner_id", "status");
CREATE INDEX "operating_ai_drafts_subject_idx" ON "operating_ai_drafts"("workspace_id", "subject_type", "subject_ref");
CREATE INDEX "operating_ai_drafts_session_idx" ON "operating_ai_drafts"("session_id");
