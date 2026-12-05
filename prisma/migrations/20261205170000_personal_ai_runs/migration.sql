-- AIINPUT-LEGACY-1：個人 AI 的用量帳（兼稽核）。純新增一張表，不動既有資料。
-- 只記中繼資料；對話內容不進資料庫。
CREATE TABLE "personal_ai_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "profile_id" UUID NOT NULL,
    "mode" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "block_reason" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_read_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_write_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "prompt_chars" INTEGER NOT NULL DEFAULT 0,
    "reply_chars" INTEGER NOT NULL DEFAULT 0,
    "duration_ms" INTEGER,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "personal_ai_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "personal_ai_runs_profile_created_idx" ON "personal_ai_runs"("profile_id", "created_at");
