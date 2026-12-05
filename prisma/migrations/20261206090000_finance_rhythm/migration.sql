-- 財務節奏（新版介面 F-01／F-02；Owner 2026-12-06 決定 #24：規則只有負責人能設）。
-- 只新增兩張表，不動既有表。空表＝全部用工作台內建的預設規則，既有行為不變。

CREATE TABLE "operating_finance_rhythms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "workbench_ref" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "frequency" TEXT NOT NULL DEFAULT 'monthly',
    "due_day" INTEGER NOT NULL DEFAULT 10,
    "due_offset" INTEGER NOT NULL DEFAULT 1,
    "method" TEXT NOT NULL DEFAULT 'check',
    "system_key" TEXT,
    "owner_key" TEXT,
    "remind_days" INTEGER NOT NULL DEFAULT 3,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operating_finance_rhythms_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "operating_finance_rhythms_workspace_ref_key" ON "operating_finance_rhythms"("workspace_id", "workbench_ref");

CREATE TABLE "operating_finance_rhythm_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "workbench_ref" TEXT NOT NULL,
    "rhythm_ref" TEXT NOT NULL,
    "period_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'done',
    "done_on" DATE,
    "done_at" TIMESTAMP(3),
    "done_by" TEXT,
    "note" TEXT,
    "file" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operating_finance_rhythm_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "operating_finance_rhythm_runs_period_key" ON "operating_finance_rhythm_runs"("workspace_id", "rhythm_ref", "period_key");
CREATE INDEX "operating_finance_rhythm_runs_ref_idx" ON "operating_finance_rhythm_runs"("workspace_id", "workbench_ref");
