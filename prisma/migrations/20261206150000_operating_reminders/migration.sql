-- 提醒（新版介面 S-04；PLN-077 #31：新表只新增，不動既有表）。
-- 空表＝沒有人設過提醒，既有行為不變。LINE 私訊推送預設關閉（PERSONAL_OS_REMINDER_LINE_PUSH）。

CREATE TABLE "operating_reminders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "workbench_ref" TEXT NOT NULL,
    "target_key" TEXT NOT NULL,
    "set_by_key" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "remind_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "guess" TEXT,
    "source_kind" TEXT NOT NULL DEFAULT 'manual',
    "source_label" TEXT,
    "source_ref" TEXT,
    "task_ref" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'site',
    "delivered_at" TIMESTAMP(3),
    "delivered_via" TEXT,
    "fail_reason" TEXT,
    "snoozed" INTEGER NOT NULL DEFAULT 0,
    "seen_at" TIMESTAMP(3),
    "line_push_day" TEXT,
    "line_pushes" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operating_reminders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "operating_reminders_workspace_ref_key" ON "operating_reminders"("workspace_id", "workbench_ref");
CREATE INDEX "operating_reminders_due_idx" ON "operating_reminders"("workspace_id", "status", "remind_at");
CREATE INDEX "operating_reminders_target_idx" ON "operating_reminders"("workspace_id", "target_key");
