-- 新版介面第 31 輪（PLN-077 · Owner #45；Owner #31 只新增）
-- AI 每日備註的執行紀錄：一個工作區一天一列，重跑同一天不重複寫；用量算進公司 AI 月預算。
CREATE TABLE "operating_ai_daily_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "day" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "cap_micro" INTEGER NOT NULL DEFAULT 1000000,
    "spent_micro" INTEGER NOT NULL DEFAULT 0,
    "batches" INTEGER NOT NULL DEFAULT 0,
    "notes" INTEGER NOT NULL DEFAULT 0,
    "usage" JSONB NOT NULL DEFAULT '[]',
    "log" JSONB NOT NULL DEFAULT '[]',
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operating_ai_daily_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "operating_ai_daily_runs_day_key" ON "operating_ai_daily_runs"("workspace_id", "day");
