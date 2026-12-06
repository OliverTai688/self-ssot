-- AI-07 · Owner #47（PLN-077 第 30 輪）：AI 對話可以釘在一個物件上（只新增、可空）。
ALTER TABLE "operating_ai_sessions" ADD COLUMN "object_type" TEXT;
ALTER TABLE "operating_ai_sessions" ADD COLUMN "object_ref" TEXT;
ALTER TABLE "operating_ai_sessions" ADD COLUMN "object_pinned_at" TIMESTAMP(3);

CREATE INDEX "operating_ai_sessions_object_idx" ON "operating_ai_sessions"("workspace_id", "object_type", "object_ref");
