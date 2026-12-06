-- 個人 LINE 私訊的送出紀錄（新版介面 S-09；PLN-077 #48：只新增，不動既有表）。
-- 空表＝沒有人打開過這幾種私訊，既有行為不變。LINE 推送預設關閉（PERSONAL_OS_REMINDER_LINE_PUSH）。

CREATE TABLE "operating_line_pushes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "actor_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'sent',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operating_line_pushes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "operating_line_pushes_once_key" ON "operating_line_pushes"("workspace_id", "actor_key", "kind", "ref");
CREATE INDEX "operating_line_pushes_day_idx" ON "operating_line_pushes"("workspace_id", "actor_key", "day");
