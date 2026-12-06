-- 新版介面第 19 輪（PLN-077 · A-06～A-08；Owner #31 第二批「AI 記憶」，只新增）
-- 長期記憶（人按「記住」才生效、範圍、來源、停用、刪除）、記憶使用紀錄、每個對話關掉的工具組。

-- AlterTable：可空欄位，舊對話＝照預設全開
ALTER TABLE "operating_ai_sessions" ADD COLUMN "toolsets_off" JSONB;

-- CreateTable
CREATE TABLE "operating_ai_memories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "owner_key" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'personal',
    "project_ref" TEXT,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'candidate',
    "source_kind" TEXT NOT NULL,
    "source_ref" TEXT,
    "source_message_id" UUID,
    "source_label" TEXT NOT NULL DEFAULT '',
    "body_hash" TEXT NOT NULL,
    "use_count" INTEGER NOT NULL DEFAULT 0,
    "last_used_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "confirmed_by_id" UUID,
    "disabled_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operating_ai_memories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operating_ai_memory_uses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "memory_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "actor_key" TEXT NOT NULL,
    "used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operating_ai_memory_uses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "operating_ai_memories_owner_idx" ON "operating_ai_memories"("workspace_id", "owner_id", "status");

-- CreateIndex
CREATE INDEX "operating_ai_memories_scope_idx" ON "operating_ai_memories"("workspace_id", "scope", "status");

-- CreateIndex
CREATE INDEX "operating_ai_memory_uses_memory_idx" ON "operating_ai_memory_uses"("memory_id", "used_at");

-- CreateIndex
CREATE INDEX "operating_ai_memory_uses_session_idx" ON "operating_ai_memory_uses"("session_id");

-- AddForeignKey
ALTER TABLE "operating_ai_memory_uses" ADD CONSTRAINT "operating_ai_memory_uses_memory_id_fkey" FOREIGN KEY ("memory_id") REFERENCES "operating_ai_memories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
